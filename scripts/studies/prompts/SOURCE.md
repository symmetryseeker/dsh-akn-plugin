# Source and attribution

The packed bits derive from [PromptEval, MMLU correctness](https://huggingface.co/datasets/PromptEval/PromptEval_MMLU_correctness/tree/1639d5ea14c362f6964f260ae81bd903af760187), published under the MIT license by the PromptEval project. Credit to Felipe Maia Polo and colleagues for [Efficient multi-prompt evaluation of LLMs](https://papers.neurips.cc/paper_files/paper/2024/hash/28236482f64a72eec43706b6f3a6c511-Abstract-Conference.html), NeurIPS 2024, and Dan Hendrycks and colleagues for [Measuring Massive Multitask Language Understanding](https://openreview.net/forum?id=d7KBjmI3GmQ), ICLR 2021. No original exam text, correct answer keys or generated completions appear in the binary. Original materials retain their respective terms.

outcomes.bin is the bit-packed correctness matrix in the subject and model order of source.json, followed by numeric template-row order, then numeric example index. Each row starts on a new byte, low bit first. The last byte has zero padding. The manifest records the revision, SHA-256 over the sorted JSON mapping from paths to upstream LFS hashes, and the packed file digest.

## MIT License for PromptEval data

Copyright (c) PromptEval contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
