#!/bin/sh
# Installs Velo's local decision model into ~/.velo/decider (about 6 GB with the weights).
# Needs uv (https://docs.astral.sh/uv). Safe to run again.
set -e
HOME_DIR="$HOME/.velo/decider"
HERE="$(cd "$(dirname "$0")" && pwd)"
REVISION="2235850e24a41221d669e87578e87f845dd3388b"
mkdir -p "$HOME_DIR"
[ -x "$HOME_DIR/venv/bin/python" ] || uv venv -q -p 3.12 "$HOME_DIR/venv"
uv pip install -q -p "$HOME_DIR/venv/bin/python" \
  "transformers==5.17.0" torch torchvision pillow opencv-python-headless safetensors accelerate huggingface_hub
"$HOME_DIR/venv/bin/python" -c "from huggingface_hub import snapshot_download; snapshot_download('vllm-sr/d3.1-nano', revision='$REVISION')"
cp "$HERE/server.py" "$HOME_DIR/server.py"
echo "Decision model installed in $HOME_DIR"
