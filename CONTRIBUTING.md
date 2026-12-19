# Contributing to the Ilm Studio front page

The Ilm Studio front page is published, but its code is proprietary (Copyright (C) 2026 Abdul, Hashim. All rights reserved). Only people the owner has invited may contribute. Contributions are made under the repository's licence; by opening a pull request you confirm the work is your own or the owner's and carries no third-party notice that conflicts with that licence.

## Ground rules

- Every source file starts with the two-line header:
  ```
  // SPDX-License-Identifier: LicenseRef-Proprietary
  // Ilm Studio front page - Copyright (C) 2026 Abdul, Hashim. All rights reserved.
  ```
  Never copy a file whose history or notice names another author.
- Third-party data and code keep their own licences and are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) with their required credit.
- No dependencies are added without the owner's approval.
- Work on a branch; never push to `main`.

## Commits

- Use the repository-local identity (`git config user.name`, `git config user.email`) set by the owner.
- One logical change per commit, with a message that says what changed.

## Author's wishes

The author asks that this code and its output not be used to train machine-learning or AI models. This is a request, not a licence term.
