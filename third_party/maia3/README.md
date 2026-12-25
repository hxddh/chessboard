# Maia-3 (5M)

The 5M checkpoint of Maia-3, from
<https://huggingface.co/UofTCSSLab/Maia3-5M> (`maia3-5m.pt`) and
<https://github.com/CSSLab/maia3>, fetched 2026-12-25. AGPL-3.0 (the
repository's `LICENSE`, copied here; the model card points to the repository
for the weights' licence). This app is GPL-3.0; section 13 of each licence
lets the two be combined, and this part stays under the AGPL. The source it
asks for is this repository.

> Monroe et al. *Chessformer: A Unified Architecture for Chess Modeling.*
> ICLR 2026. <https://arxiv.org/abs/2605.19091>

A transformer that predicts the move a person plays, given the ratings of
both players, trained on Lichess games. The app runs the policy head only.

| file | what | sha256 |
|---|---|---|
| maia3-5m.pt (not kept here) | the published checkpoint | ba14208b2992d85502f5fb501934abf6aaaeb355e9f3fdf90e326911f562524f |
| maia3-5m.q8.bin | what the app loads | 27306347e4f81b79e4e05a626e68cc677d96447da967e2571f97762160c5e4e6 |

**Changed from upstream:** `scripts/export-maia3.py` wrote the tensors the
policy head needs in the order `src/human-net/net.c` reads them, the large
matrices as int8 with one float scale a row (20.4 MB → 5.3 MB). The value and
thinking-time heads are left out. The forward pass is this app's own code;
none of the repository's is used. `scripts/test-human.mjs` holds the result
to the published model's answers (`scripts/fixtures/maia3-reference.json`).
