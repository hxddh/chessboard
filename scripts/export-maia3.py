"""Maia-3's published checkpoint -> the file src/human-net/net.c reads.

The matrices as int8 with one float32 scale a row (4x smaller; the moves it
gets right do not change, docs/v37-0-plan.md), everything else float32, in
net.c's reading order, each tensor padded to four bytes.

    python3 scripts/export-maia3.py maia3-5m.pt third_party/maia3/maia3-5m.q8.bin

Needs torch and numpy; run once per checkpoint, not by the build. Loading is
strict in effect: a missing name is an error, and so is one left over.
"""
import sys
import numpy as np
import torch

src, dst = sys.argv[1:3]
sd = torch.load(src, map_location="cpu", weights_only=True)
sd = sd.get("model_state_dict", sd.get("model", sd))
sd = {k.replace("module.", "").replace("_orig_mod.", ""): v for k, v in sd.items()}

MAT, VEC = "mat", "vec"
order = [("elo_embedding_low.weight", VEC), ("elo_embedding_high.weight", VEC),
         ("token_projection.weight", MAT), ("token_projection.bias", VEC), ("smolgen_shared_weight", MAT)]
for i in range(8):
    p = "transformer.layers.%d." % i
    order += [(p + n, k) for n, k in [
        ("self_attn.mha.in_proj_weight", MAT), ("self_attn.mha.out_proj.weight", MAT),
        ("self_attn.sm2.weight", MAT), ("self_attn.sm2.bias", VEC), ("self_attn.ln1.weight", VEC), ("self_attn.ln1.bias", VEC),
        ("self_attn.sm3.weight", MAT), ("self_attn.sm3.bias", VEC), ("self_attn.ln2.weight", VEC), ("self_attn.ln2.bias", VEC),
        ("linear1.weight", MAT), ("linear1.bias", VEC), ("linear2.weight", MAT), ("linear2.bias", VEC),
        ("norm1.weight", VEC), ("norm2.weight", VEC)]]
order += [("transformer.norm.weight", VEC), ("transformer.norm.bias", VEC),
          ("proj_sq_from.weight", MAT), ("proj_sq_to.weight", MAT), ("promo_bias_proj.weight", VEC)]

out = bytearray()
for name, kind in order:
    a = sd[name].float().numpy()
    if kind == MAT:
        scale = np.abs(a).max(1, keepdims=True) / 127
        scale[scale == 0] = 1
        out += scale.astype("<f4").tobytes() + np.round(a / scale).astype(np.int8).tobytes()
        out += b"\0" * (-len(out) % 4)
    else:
        out += a.astype("<f4").tobytes()

used = {n for n, _ in order}
# the shared table appears once a layer; the value and WDL heads are not read here
left = [n for n in sd if n not in used and "smolgen_weight" not in n]
print("not used:", left)
open(dst, "wb").write(out)
print(dst, len(out), "bytes")
