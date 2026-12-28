# Study 43 inputs

All upstream files were fetched from fixed public repository revisions. [refs.json](./refs.json) lists the paths, byte sizes and digests. Files backed by LFS use the published SHA-256. Other entries use the Git blob identifier. No raw corpus text, pretrained weights, account data or local database files are distributed. Source datasets and models retain their original terms. This is a custom few-shot classification protocol. [MTEB](https://aclanthology.org/2023.eacl-main.148/) supplies several dataset releases, but these results do not reproduce a leaderboard protocol.

## English releases

The table uses the upstream training and test splits. K is the number of visible reviewed training items pooled across the four nodes in a single allocation. "Across four" counts distinct training indices across the four allocations. All test texts were kept except empty and repeated normalized entries. [Flow counts](./flow.json) include all exclusions.

| Key | Dataset and pinned revision | Classes | Raw test | Used test | K | Across four |
|---|---|---:|---:|---:|---:|---:|
| news | [AG News](https://huggingface.co/datasets/fancyzhx/ag_news/tree/eb185aade064a813bc0b7f42de02595523103ca4) | 4 | 7600 | 7600 | 128 | 512 |
| emotion | [Emotion](https://huggingface.co/datasets/mteb/emotion/tree/13535ec7ed83ac3920c40db3c3fd4133af55cc06) | 6 | 1986 | 1986 | 192 | 746 |
| intent | [Amazon MASSIVE intent, English](https://huggingface.co/datasets/mteb/amazon_massive_intent/tree/940fd47a81eaa7f2cc7b129674d945d618ac38c2) | 60 | 2974 | 2970 | 1836 | 4996 |
| domain | [MTOP domain, English](https://huggingface.co/datasets/mteb/mtop_domain/tree/b8451f34e224fe9b3b82ac712dba88dcdc9eb58f) | 11 | 2185 | 2184 | 352 | 1351 |
| tweet | [Tweet Sentiment Extraction](https://huggingface.co/datasets/mteb/tweet_sentiment_extraction/tree/7261898ee3b9a739595e8dbf41df6b2332f429bb) | 3 | 3432 | 3430 | 96 | 382 |
| counter | [Amazon Counterfactual, English](https://huggingface.co/datasets/mteb/amazon_counterfactual/tree/b9867e02b01002698f60c07fb8efdce8c5020ee8) | 2 | 335 | 335 | 64 | 246 |
| subjectivity | [SUBJ](https://huggingface.co/datasets/SetFit/subj/tree/f3c1162e678417f664d76b21864fdb87b0615fcf) | 2 | 2000 | 2000 | 64 | 254 |
| forum | [20 Newsgroups](https://huggingface.co/datasets/SetFit/20_newsgroups/tree/f1b91292074e7cfb69be58b642d583ec262f30ed) | 20 | 7532 | 7296 | 640 | 2330 |

With text normalized by NFKC, case folding and whitespace, 93 training rows matched a test string and were excluded. Two normalized test strings in the MTOP panel also appeared in an earlier test panel. Task vocabularies and histories are separate. We did not attempt semantic or pretraining deduplication. The least frequent MASSIVE training class has four records, one per receiver. Its historical first guess, after excluding that record, cannot select the missing class.

## Encoders and implementation

- [sentence-transformers/all-MiniLM-L6-v2](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2/tree/1110a243fdf4706b3f48f1d95db1a4f5529b4d41). Six transformer layers and attention-mask mean pooling.
- [BAAI/bge-small-en-v1.5](https://huggingface.co/BAAI/bge-small-en-v1.5/tree/5c38ec7c405ec4b44b94cc5a9bb96e735b38267a). Twelve transformer layers, first token, no extra prompt.
- [intfloat/e5-small-v2](https://huggingface.co/intfloat/e5-small-v2/tree/ffb93f3bd4047442299a41ebb6fa998a38507c52). Twelve transformer layers with the query prefix and attention-mask mean pooling.
- [scikit-learn TF-IDF](https://scikit-learn.org/stable/modules/generated/sklearn.feature_extraction.text.TfidfVectorizer.html). Word unigrams and bigrams, sublinear TF and smoothed IDF. Vocabulary and IDF use the common unlabeled union of selected training texts across allocations. Test rows never inform the fit.

Neural encoders produced unit-normalized, 384-dimensional representations in FP32 on a local GPU. Long texts were truncated at 128 tokens including special tokens. The lexical representation uses the full text. These four receivers share one decision algorithm. They are neither four independent samples from a model population nor general-purpose coding agents.

Reference software included Python 3.12, torch 2.5.1+cu121, transformers 5.7.0, tokenizers 0.22.2, safetensors 0.7.0, NumPy 2.4.6, SciPy 1.17.1, scikit-learn 1.8.0, PyArrow 24.0.0, requests 2.33.0 and Node 24.14.1. Model reconstruction uses local safetensors only and disables remote code. Hardware and numeric libraries can affect close decision boundaries.
