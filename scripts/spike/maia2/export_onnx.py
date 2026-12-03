"""Maia-2 spike (docs/spike-maia2.md): rapid_model.pt -> ONNX (fp32, fp16, int8 variants).

Run inside the scratchpad venv, isolated:

    venv/bin/python -I export_onnx.py <maia2-src-dir> <rapid_model.pt> <out-dir>

<maia2-src-dir> is a checkout of CSSLab/maia2 (the model code is imported
from it); nothing here is shipped. Only the policy and value heads are kept:
the side-info head (fc_2, a training-only auxiliary loss) is cut from the
graph, so its weights do not land in the file.

Graph inputs  board   float32 [N,18,8,8]  (utils.board_to_tensor of the
                                            side-to-move-as-White board)
              elo_self int64  [N]          (map_to_category bucket 0..10)
              elo_oppo int64  [N]
Graph outputs policy  float32 [N,1880]     (raw logits, mask then softmax)
              value   float32 [N]          (tanh-ish; /2+0.5 = side-to-move score)
"""

import hashlib
import json
import os
import sys


def main():
    src, ckpt, out = sys.argv[1:4]
    sys.path.insert(0, os.path.abspath(src))
    import torch
    from maia2.main import MAIA2Model
    from maia2.train import load_model_state_dict
    from maia2.utils import create_elo_dict, get_all_possible_moves, parse_args

    cfg = parse_args(os.path.join(src, "maia2", "configs", "maia2-training.yaml"))
    moves = get_all_possible_moves()
    model = MAIA2Model(len(moves), create_elo_dict(), cfg)
    sd = torch.load(ckpt, map_location="cpu", weights_only=True)
    load_model_state_dict(model, sd["model_state_dict"])
    model.eval()

    class Heads(torch.nn.Module):
        def __init__(self, m):
            super().__init__()
            self.m = m

        def forward(self, board, elo_self, elo_oppo):
            m = self.m
            b = board.shape[0]
            embs = m.chess_cnn(board).view(b, m.cfg.vit_length, 64)
            x = m.to_patch_embedding(embs) + m.pos_embedding
            e = torch.cat((m.elo_embedding(elo_self), m.elo_embedding(elo_oppo)), dim=1)
            x = m.last_ln(m.transformer(x, e).mean(dim=1))
            value = m.fc_3(torch.relu(m.fc_3_1(x))).squeeze(-1)
            return m.fc_1(x), value

    heads = Heads(model).eval()
    n_all = sum(p.numel() for p in model.parameters())
    n_kept = n_all - sum(p.numel() for p in model.fc_2.parameters())

    os.makedirs(out, exist_ok=True)
    fp32 = os.path.join(out, "maia2-rapid-fp32.onnx")
    dummy = (torch.zeros(1, 18, 8, 8), torch.tensor([5]), torch.tensor([5]))
    torch.onnx.export(
        heads, dummy, fp32, dynamo=False, opset_version=17,
        input_names=["board", "elo_self", "elo_oppo"], output_names=["policy", "value"],
        dynamic_axes={"board": {0: "n"}, "elo_self": {0: "n"}, "elo_oppo": {0: "n"},
                      "policy": {0: "n"}, "value": {0: "n"}},
    )

    import onnx
    from onnxconverter_common import float16
    m16 = float16.convert_float_to_float16(onnx.load(fp32), keep_io_types=True)
    fp16 = os.path.join(out, "maia2-rapid-fp16.onnx")
    onnx.save(m16, fp16)

    from onnxruntime.quantization import QuantType, quantize_dynamic
    from onnxruntime.quantization.shape_inference import quant_pre_process
    pre = os.path.join(out, "maia2-rapid-pre.onnx")
    quant_pre_process(fp32, pre)
    int8 = os.path.join(out, "maia2-rapid-int8.onnx")
    quantize_dynamic(pre, int8, weight_type=QuantType.QInt8, op_types_to_quantize=["MatMul", "Gemm"])
    int8c = os.path.join(out, "maia2-rapid-int8conv.onnx")
    quantize_dynamic(pre, int8c, weight_type=QuantType.QInt8,
                     op_types_to_quantize=["MatMul", "Gemm", "Conv"])
    os.remove(pre)
    # int8 MatMul/Gemm weights + every other big float weight stored as fp16
    # and cast back to fp32 at load (ORT folds the Cast): weight-only fp16,
    # the arithmetic stays fp32
    def fp16_storage(model):
        import numpy as np
        from onnx import helper, numpy_helper
        g = model.graph
        for init in list(g.initializer):
            if init.data_type != onnx.TensorProto.FLOAT or np.prod(init.dims) < 1024:
                continue
            arr = numpy_helper.to_array(init).astype(np.float16)
            name = init.name
            g.initializer.remove(init)
            g.initializer.append(numpy_helper.from_array(arr, name + "_fp16"))
            g.node.insert(0, helper.make_node("Cast", [name + "_fp16"], [name], to=onnx.TensorProto.FLOAT))
        return model

    int8h = os.path.join(out, "maia2-rapid-int8fp16.onnx")
    onnx.save(fp16_storage(onnx.load(int8)), int8h)
    fp16w = os.path.join(out, "maia2-rapid-fp16w.onnx")
    onnx.save(fp16_storage(onnx.load(fp32)), fp16w)

    # torch reference answers for the parity check in the JS harness
    import chess
    from maia2.utils import board_to_tensor
    fens = [
        "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
        "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1",
        "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4",
    ]
    ref = []
    with torch.no_grad():
        for fen in fens:
            bd = chess.Board(fen)
            if not bd.turn:
                bd = bd.mirror()
            t = board_to_tensor(bd).unsqueeze(0)
            for cat in (0, 4, 8, 10):
                pol, val = heads(t, torch.tensor([cat]), torch.tensor([cat]))
                ref.append({"fen": fen, "cat": cat, "top": int(pol[0].argmax()),
                            "logits8": [round(float(v), 4) for v in pol[0][:8]],
                            "value": round(float(val[0]), 5)})

    def sha(p):
        h = hashlib.sha256()
        with open(p, "rb") as f:
            for chunk in iter(lambda: f.read(1 << 20), b""):
                h.update(chunk)
        return h.hexdigest()

    info = {
        "params_total": n_all, "params_kept": n_kept,
        "moves": moves,
        "files": {os.path.basename(p): {"bytes": os.path.getsize(p), "sha256": sha(p)}
                  for p in (ckpt, fp32, fp16, fp16w, int8, int8c, int8h)},
        "torch": torch.__version__, "onnx": onnx.__version__,
        "reference": ref,
    }
    with open(os.path.join(out, "export-info.json"), "w") as f:
        json.dump(info, f)
    print(json.dumps({k: v for k, v in info.items() if k not in ("moves", "reference")}, indent=1))


if __name__ == "__main__":
    main()
