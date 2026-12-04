#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
export PATH="/opt/homebrew/bin:/usr/local/bin:${PATH}"

cd "${ROOT_DIR}"

if ! command -v node >/dev/null 2>&1; then
  echo "[错误] 未检测到 Node.js，请先安装 Node.js 22+。" >&2
  exit 1
fi

if [ ! -d "${ROOT_DIR}/node_modules" ]; then
  echo "[信息] 正在安装项目依赖..."
  npm install
fi

if [ ! -f "${ROOT_DIR}/apps/server/dist/index.js" ] || [ ! -f "${ROOT_DIR}/apps/web/dist/index.html" ]; then
  echo "[信息] 正在构建生产包..."
  npm run build
fi

export NODE_ENV="${NODE_ENV:-production}"
export HOST="${HOST:-0.0.0.0}"
export PORT="${PORT:-3080}"
export DATA_DIR="${DATA_DIR:-${ROOT_DIR}/data}"
export COOKIE_SECURE="${COOKIE_SECURE:-false}"

echo "=========================================="
echo "  PM 文档托管中心已准备就绪"
echo "  访问地址: http://localhost:${PORT}${BASE_PATH:-}"
echo "  数据目录: ${DATA_DIR}"
echo "=========================================="

exec node "${ROOT_DIR}/apps/server/dist/index.js"
