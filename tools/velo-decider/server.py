"""Velo's local decision model: typed questions about an email, answered with probabilities.

Speaks JSON lines on stdin/stdout so the app needs no port and no token:
  {"id": 1, "op": "ping"}
  {"id": 2, "op": "decide", "questions": {...}, "items": [{"key": "...", "state": "..."}]}
Each request gets one line back with the same id. The model is loaded on the first
"decide" and the process exits after IDLE_SECONDS without a request, which frees its memory;
the app starts it again when needed. Nothing here touches the network: the model's files
must already be on disk (see setup.sh).
"""
import json
import os
import sys
import threading
import time

MODEL = "vllm-sr/d3.1-nano"
# Pinned: the repository ships the code that runs the model, so it must not change under us.
REVISION = "2235850e24a41221d669e87578e87f845dd3388b"
IDLE_SECONDS = 600

os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

# The protocol owns the real stdout; anything a library prints goes to stderr.
protocol = os.fdopen(os.dup(1), "w", buffering=1)
os.dup2(2, 1)
sys.stdout = sys.stderr

_model = None
_last = time.monotonic()


def model():
    global _model
    if _model is None:
        import torch
        from transformers import AutoModel

        loaded = AutoModel.from_pretrained(MODEL, revision=REVISION, trust_remote_code=True)
        if torch.backends.mps.is_available():
            loaded = loaded.to("mps")
        elif torch.cuda.is_available():
            loaded = loaded.to("cuda")
        _model = loaded
    return _model


def decide(request):
    questions = request["questions"]
    results = []
    for item in request.get("items", []):
        started = time.perf_counter()
        try:
            answers = model().system_one(state=item["state"], questions=questions)["answers"]
            results.append({"key": item["key"], "answers": answers, "ms": round((time.perf_counter() - started) * 1000)})
        except Exception as error:  # one bad email must not fail the batch
            results.append({"key": item["key"], "error": repr(error)[:300]})
    return {"results": results, "model": f"{MODEL}@{REVISION[:8]}"}


def watchdog():
    while True:
        time.sleep(30)
        if time.monotonic() - _last > IDLE_SECONDS:
            os._exit(0)


def main():
    global _last
    threading.Thread(target=watchdog, daemon=True).start()
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        _last = time.monotonic()
        request_id = None
        try:
            request = json.loads(line)
            request_id = request.get("id")
            op = request.get("op")
            if op == "ping":
                reply = {"ok": True, "loaded": _model is not None}
            elif op == "decide":
                reply = decide(request)
            else:
                reply = {"error": f"unknown op: {op}"}
        except Exception as error:
            reply = {"error": repr(error)[:300]}
        reply["id"] = request_id
        protocol.write(json.dumps(reply) + "\n")
        _last = time.monotonic()


if __name__ == "__main__":
    main()
