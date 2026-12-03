"""Maia-2 spike: the reference answers from Maia-2's own Python (torch),
for parity.mjs to hold the JS encoder + ONNX runtimes to.

    venv/bin/python -I ref_torch.py <maia2-src-dir> <rapid_model.pt> <positions.json> <out.json>

Each position goes through maia2.inference.preprocessing exactly (FEN first
normalised by python-chess, which drops an en-passant square no pawn can
use, as the training data's board.fen() did), self = opponent bucket, all 11
buckets. Output per position: top move (real-board UCI) and its probability
per bucket.
"""

import json
import os
import sys


def main():
    src, ckpt, pos_path, out_path = sys.argv[1:5]
    sys.path.insert(0, os.path.abspath(src))
    import chess
    import torch
    from maia2.inference import _masked_softmax, preprocessing
    from maia2.main import MAIA2Model
    from maia2.train import load_model_state_dict
    from maia2.utils import create_elo_dict, get_all_possible_moves, mirror_move, parse_args

    cfg = parse_args(os.path.join(src, "maia2", "configs", "maia2-training.yaml"))
    moves = get_all_possible_moves()
    mdict = {m: i for i, m in enumerate(moves)}
    elo_dict = create_elo_dict()
    model = MAIA2Model(len(moves), elo_dict, cfg)
    load_model_state_dict(model, torch.load(ckpt, map_location="cpu", weights_only=True)["model_state_dict"])
    model.eval()
    torch.set_num_threads(4)

    positions = json.load(open(pos_path))
    # bucket representative Elos: 1000 → bucket 0, 1150 → 1, … 1950 → 9, 2100 → 10
    elos = [1000] + [1150 + 100 * k for k in range(9)] + [2100]
    out = []
    with torch.no_grad():
        for p in positions:
            fen = chess.Board(p["fen"]).fen()
            black = fen.split(" ")[1] == "b"
            boards, es, eo, masks = [], [], [], []
            for e in elos:
                b, s, o, lm = preprocessing(fen, e, e, elo_dict, mdict)
                boards.append(b); es.append(s); eo.append(o); masks.append(lm)
            logits, _, value = model(torch.stack(boards), torch.tensor(es), torch.tensor(eo))
            probs = _masked_softmax(logits, torch.stack(masks))
            row = []
            for k in range(len(elos)):
                i = int(probs[k].argmax())
                u = moves[i]
                row.append({"top": mirror_move(u) if black else u, "p": round(float(probs[k][i]), 5),
                            "value": round(float(value[k]), 5)})
            out.append(row)
    json.dump(out, open(out_path, "w"))


if __name__ == "__main__":
    main()
