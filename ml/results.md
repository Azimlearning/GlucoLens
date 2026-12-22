# GlucoLens Malaysian dish classifier: results

Generated 2026-12-22 14:51 UTC by `ml/train_food_classifier.py`.

## Setup

- Backbone: `efficientnet_b0` (ImageNet weights), input 224px, seed 42
- Phase 1 (head only): 8 epochs; phase 2 (last 3 stages unfrozen): 14 epochs
- Classes: 22 (21 catalogue dishes + `other`)
- Split (stratified, per class): train 801, val 175, test 175
- CPU training time: 18.4 min
- ONNX size: 16.1 MB; max |softmax diff| vs PyTorch on test images: 2.50e-06

## Held-out test set

- **Top-1: 74.9%**  
- **Top-3: 90.9%**  
- Images: 175
- LLM-down fallback threshold (val, catalogue predictions, target precision 90%): confidence >= 0.55 (val precision 0.936, coverage 0.475)

### Per-class accuracy (test)

| Class | Images (all) | Test n | Top-1 | Top-3 |
|---|---:|---:|---:|---:|
| Ais Kacang | 10 | 2 | 100% | 100% |
| Ayam Goreng | 20 | 3 | 100% | 100% |
| Cendol | 14 | 2 | 50% | 50% |
| Char Kway Teow | 18 | 3 | 33% | 67% |
| Daging Rendang | 22 | 3 | 67% | 100% |
| Hokkien Mee | 12 | 2 | 50% | 100% |
| Ikan Bakar | 31 | 5 | 60% | 80% |
| Karipap | 17 | 3 | 33% | 67% |
| Laksa | 63 | 9 | 89% | 100% |
| Mee Goreng | 16 | 2 | 100% | 100% |
| Nasi Ayam | 63 | 9 | 67% | 89% |
| Nasi Briyani | 34 | 5 | 60% | 80% |
| Nasi Goreng | 71 | 11 | 73% | 91% |
| Nasi Kandar | 11 | 2 | 50% | 100% |
| Nasi Lemak | 74 | 11 | 91% | 91% |
| Pisang Goreng | 12 | 2 | 50% | 100% |
| Roti Canai | 18 | 3 | 100% | 100% |
| Roti Telur | 17 | 3 | 100% | 100% |
| Satay | 95 | 14 | 86% | 93% |
| Teh Tarik | 10 | 2 | 100% | 100% |
| Wantan Mee | 59 | 9 | 89% | 89% |
| other | 464 | 70 | 71% | 91% |

### Worst confusions (test)

| True | Predicted | Count |
|---|---|---:|
| other | Wantan Mee | 4 |
| other | Ayam Goreng | 4 |
| other | Satay | 3 |
| Karipap | other | 2 |
| Nasi Goreng | Nasi Briyani | 2 |
| other | Nasi Briyani | 2 |
| other | Nasi Ayam | 2 |
| Cendol | Ais Kacang | 1 |
| Char Kway Teow | Roti Telur | 1 |
| Char Kway Teow | Ikan Bakar | 1 |
| Daging Rendang | other | 1 |
| Hokkien Mee | other | 1 |

## Out-of-distribution check: myFood11 (evaluation only, never trained on)

Different photographers and styles than the training data. Top-1 66.2%, top-3 93.3% on 240 images.

| Class | n | Top-1 | Top-3 |
|---|---:|---:|---:|
| Ayam Goreng | 40 | 48% | 88% |
| Karipap | 40 | 52% | 92% |
| Laksa | 40 | 85% | 95% |
| Mee Goreng | 40 | 55% | 90% |
| Nasi Goreng | 40 | 80% | 100% |
| other | 40 | 78% | 95% |

Most common OOD confusions: Karipap -> other (15), Mee Goreng -> other (14), Ayam Goreng -> Daging Rendang (9), Ayam Goreng -> other (6), Nasi Goreng -> Nasi Briyani (4), Laksa -> Wantan Mee (3)

## Training history (val)

| Epoch | Phase | Train acc | Val acc |
|---:|---|---:|---:|
| 1 | head | 0.236 | 0.486 |
| 2 | head | 0.563 | 0.589 |
| 3 | head | 0.688 | 0.617 |
| 4 | head | 0.720 | 0.663 |
| 5 | head | 0.753 | 0.680 |
| 6 | head | 0.789 | 0.680 |
| 7 | head | 0.773 | 0.680 |
| 8 | head | 0.790 | 0.680 |
| 9 | finetune | 0.518 | 0.594 |
| 10 | finetune | 0.699 | 0.629 |
| 11 | finetune | 0.838 | 0.697 |
| 12 | finetune | 0.894 | 0.760 |
| 13 | finetune | 0.921 | 0.754 |
| 14 | finetune | 0.950 | 0.743 |
| 15 | finetune | 0.943 | 0.743 |
| 16 | finetune | 0.958 | 0.766 |
| 17 | finetune | 0.986 | 0.771 |
| 18 | finetune | 0.976 | 0.754 |
| 19 | finetune | 0.988 | 0.760 |
| 20 | finetune | 0.978 | 0.766 |
| 21 | finetune | 0.988 | 0.777 |
| 22 | finetune | 0.983 | 0.760 |

## Backend preprocessing parity

The backend (`backend/tools/food_classifier.py`) preprocesses with Pillow + numpy instead of torchvision.
On the same 175 test images through the exported ONNX model: backend top-1 74.3 % vs 74.9 % with the
training transform; the two pipelines give the same top-1 on 99.4 % of images (max probability difference 0.054).
Backend CPU latency: ~11 ms/image steady state (decode + preprocess + inference), ~0.4 s first call (session load).
