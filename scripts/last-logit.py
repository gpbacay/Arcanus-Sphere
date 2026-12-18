"""Rewrites a language model's ONNX file so it scores the next word for the last position only, not for every word of
the prompt. Qwen3's vocabulary is 152k words: for a 600-word prompt the unchanged model writes out 365 MB of scores
it never reads, which on the dev laptop's integrated GPU cost seconds before the first word (and up to 26 s when
memory ran short). Same replies, word for word: the next word is chosen from the last position's scores either way.
Run by `npm run models -- --qwen`. Needs `pip install onnx`. Usage: python scripts/last-logit.py <model.onnx>"""
import sys

import numpy as np
import onnx
from onnx import helper, numpy_helper

path = sys.argv[1]
model = onnx.load(path)
graph = model.graph
producer = {out: node for node in graph.node for out in node.output}
if "last_logit" in producer:
    sys.exit(0)  # done already
# From the logits back to lm_head, the MatMul that turns each position's hidden state into its scores.
head = producer["logits"]
while head.op_type not in ("MatMul", "MatMulNBits", "Gemm"):
    head = producer[head.input[0]]
hidden = head.input[0]
for name, value in (("last_logit_start", -1), ("last_logit_end", 2**62), ("last_logit_axis", 1)):
    graph.initializer.append(numpy_helper.from_array(np.array([value], dtype=np.int64), name))
nodes = list(graph.node)
nodes.insert(nodes.index(producer[hidden]) + 1, helper.make_node("Slice", [hidden, "last_logit_start", "last_logit_end", "last_logit_axis"], ["last_logit"], name="last_logit"))
head.input[0] = "last_logit"
del graph.node[:]
graph.node.extend(nodes)
onnx.save(model, path)
print(f"[models] {path}: logits for the last position only")
