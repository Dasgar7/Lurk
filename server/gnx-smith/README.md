# GNX SMITH local knowledge store

This folder is the first Lurk-integrated knowledge base for GNX SMITH.

- Markdown documents are searchable knowledge sources.
- The server ranks matching sections against the user's question.
- Matching passages are returned with source filenames.
- Unknown questions receive an explicit low-confidence response.
- No third-party model API or GPU is used by this prototype.

This is retrieval-based answering (a small RAG-style foundation), not model training or a full generative language model. Training examples are maintained separately in the GNX-SMITH project and can later support fine-tuning a selected base model.
