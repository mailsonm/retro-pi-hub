#!/usr/bin/env bash
# ==============================================================================
# Retro-Pi Hub - Local CA & LAN HTTPS Certificate Provisioning
# Generates an Android/iOS-compatible X.509 v3 Root CA and SAN leaf cert
# Author: Mailson Maia Alves
# ==============================================================================
set -euo pipefail

LAN_IP="${1:-$(hostname -I | awk '{print $1}')}"
CERTS_DIR="${2:-${HOME}/.retro-pi-hub/certs}"
HOST_NAME="$(hostname -s 2>/dev/null || echo 'retropie')"

if [ -z "$LAN_IP" ]; then
    echo "Error: Could not determine LAN IP address. Pass it as the first argument." >&2
    exit 1
fi

mkdir -p "$CERTS_DIR"
chmod 700 "$CERTS_DIR"

CA_KEY="$CERTS_DIR/retro-pi-hub-ca.key"
CA_CERT="$CERTS_DIR/retro-pi-hub-ca.crt"
SERVER_KEY="$CERTS_DIR/server.key"
SERVER_CSR="$CERTS_DIR/server.csr"
SERVER_LEAF="$CERTS_DIR/server-leaf.crt"
SERVER_CERT="$CERTS_DIR/server.crt"

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

CA_EXT="$TMP_DIR/ca-ext.cnf"
SERVER_EXT="$TMP_DIR/server-ext.cnf"

cat > "$CA_EXT" <<EOF
[v3_ca]
subjectKeyIdentifier=hash
authorityKeyIdentifier=keyid:always,issuer
basicConstraints=critical,CA:TRUE
keyUsage=critical,digitalSignature,cRLSign,keyCertSign
EOF

if [ ! -f "$CA_KEY" ] || [ ! -f "$CA_CERT" ]; then
    echo "==> Generating 10-year Retro-Pi Hub Local Root CA..."
    openssl genrsa -out "$CA_KEY" 2048
    chmod 600 "$CA_KEY"
    openssl req -x509 -new -nodes -key "$CA_KEY" -sha256 -days 3650 \
        -subj "/CN=Retro-Pi Hub Local CA/O=Retro-Pi Hub" \
        -extensions v3_ca -config <(cat /etc/ssl/openssl.cnf "$CA_EXT" 2>/dev/null || printf "[req]\ndistinguished_name=dn\n[dn]\n"; cat "$CA_EXT") \
        -out "$CA_CERT"
    chmod 644 "$CA_CERT"
else
    echo "==> Reusing existing Root CA at $CA_CERT"
fi

cat > "$SERVER_EXT" <<EOF
basicConstraints=CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectKeyIdentifier=hash
authorityKeyIdentifier=keyid,issuer
subjectAltName=IP:${LAN_IP},IP:127.0.0.1,DNS:${HOST_NAME}.local,DNS:${HOST_NAME},DNS:localhost
EOF

echo "==> Generating 395-day SAN leaf certificate for IP ${LAN_IP} (${HOST_NAME}.local)..."
openssl genrsa -out "$SERVER_KEY" 2048
chmod 600 "$SERVER_KEY"

openssl req -new -key "$SERVER_KEY" \
    -subj "/CN=${LAN_IP}/O=Retro-Pi Hub" \
    -out "$SERVER_CSR"

openssl x509 -req -in "$SERVER_CSR" -CA "$CA_CERT" -CAkey "$CA_KEY" -CAcreateserial \
    -out "$SERVER_LEAF" -days 395 -sha256 -extfile "$SERVER_EXT"

# Serve full chain (leaf + CA)
cat "$SERVER_LEAF" "$CA_CERT" > "$SERVER_CERT"
chmod 644 "$SERVER_CERT"
rm -f "$SERVER_CSR" "$SERVER_LEAF" "$CERTS_DIR/retro-pi-hub-ca.srl"

openssl verify -CAfile "$CA_CERT" "$SERVER_CERT"

echo ""
echo "=========================================================="
echo "🔒  LAN HTTPS CERTIFICATES READY  🔒"
echo "=========================================================="
echo "CA Certificate:     $CA_CERT"
echo "Server Certificate: $SERVER_CERT"
echo "Server Key:         $SERVER_KEY"
echo "SANs:               IP:${LAN_IP}, IP:127.0.0.1, ${HOST_NAME}.local, ${HOST_NAME}, localhost"
echo "=========================================================="
