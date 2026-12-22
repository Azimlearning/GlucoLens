# Test fixture images

Downscaled to 320 px for `backend/tests/unit/test_food_classifier.py`. Both are free of copyright restrictions.

| File | Source (Wikimedia Commons) | Author | Licence |
|---|---|---|---|
| `nasi_lemak.jpg` | https://commons.wikimedia.org/wiki/File:Nasi_Lemak.JPG | David | Public domain |
| `satay.jpg` | https://commons.wikimedia.org/wiki/File:Satay.JPG | Miansari66 | CC0 |

Both photos are also part of the training pool (codeazura666/malaysian-food-dataset), so these tests
check that real inference runs end to end; they are not an accuracy measurement (see `ml/results.md`).
