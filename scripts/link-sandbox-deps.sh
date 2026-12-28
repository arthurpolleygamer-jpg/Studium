#!/usr/bin/env bash
# Uso exclusivo em ambientes SEM acesso à rede (como o sandbox de desenvolvimento
# inicial), onde `npm install` não funciona. Cria node_modules com links para
# pacotes já instalados globalmente. Em uma máquina normal, use `npm install`.
set -euo pipefail
SRC=/opt/npm-tools/node_modules
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$ROOT/node_modules/@types"
for pkg in markdown-it dompurify katex entities linkify-it mdurl punycode.js uc.micro argparse react react-dom zod esbuild typescript tsx scheduler get-tsconfig resolve-pkg-maps jszip lie pako readable-stream setimmediate immediate inherits isarray process-nextick-args safe-buffer string_decoder util-deprecate core-util-is; do
  [ -e "$SRC/$pkg" ] && ln -sfn "$SRC/$pkg" "$ROOT/node_modules/$pkg"
done
ln -sfn "$SRC/@esbuild" "$ROOT/node_modules/@esbuild"
ln -sfn "$SRC/@types/node" "$ROOT/node_modules/@types/node"
[ -e "$SRC/@types/katex" ] && ln -sfn "$SRC/@types/katex" "$ROOT/node_modules/@types/katex"
# dependências transitivas de @types/node
[ -e "$SRC/undici-types" ] && ln -sfn "$SRC/undici-types" "$ROOT/node_modules/undici-types"
echo "node_modules vinculado a $SRC"
