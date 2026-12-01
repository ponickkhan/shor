"""Offline forced alignment of a known script to canonical Shor PCM. One model load per batch."""
import base64
import io
import json
import re
import sys
import wave

import numpy as np
import torch
from scipy.signal import resample_poly
from transformers import WhisperForConditionalGeneration, WhisperProcessor
from transformers.models.whisper.generation_whisper import _dynamic_time_warping, _median_filter


def align(model, processor, item):
    text = item["text"]
    words = re.findall(r"\S+", text)
    if not words or len(text) > 1600:
        return None
    with wave.open(io.BytesIO(base64.b64decode(item["wav"], validate=True))) as wav:
        if wav.getparams()[:3] != (1, 2, 22050) or not 2205 <= wav.getnframes() <= 30 * 22050:
            return None
        audio = np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2").astype(np.float32) / 32768
    tokenizer = processor.tokenizer
    prefix = tokenizer.prefix_tokens
    tokens, offsets = [], []
    for word in words:
        offsets.append(len(tokens))
        tokens.extend(tokenizer.encode((" " if tokens else "") + word, add_special_tokens=False))
    if len(tokens) + len(prefix) + 1 > model.config.max_target_positions:
        return None
    features = processor.feature_extractor(resample_poly(audio, 320, 441), sampling_rate=16000, return_tensors="pt")
    with torch.inference_mode():
        out = model(input_features=features.input_features, decoder_input_ids=torch.tensor([prefix + tokens]),
                    output_attentions=True, use_cache=False)
        frames = max(2, round(len(audio) / 441))
        weights = torch.stack([out.cross_attentions[layer][0, head, len(prefix)-1:, :frames]
                               for layer, head in model.generation_config.alignment_heads])
        weights = (weights - weights.mean(dim=1, keepdim=True)) / weights.std(dim=1, keepdim=True, unbiased=False).clamp_min(1e-6)
        if frames > 4:
            weights = _median_filter(weights, 7)
        token_indices, times = _dynamic_time_warping(-weights.mean(dim=0).double().numpy())
    first = times[np.r_[True, np.diff(token_indices) != 0]]
    return [round(float(first[i]) * .02, 3) for i in offsets]


if __name__ == "__main__":
    torch.set_num_threads(3)
    processor = WhisperProcessor.from_pretrained("openai/whisper-base", local_files_only=True)
    processor.tokenizer.set_prefix_tokens(language="bn", task="transcribe", predict_timestamps=False)
    model = WhisperForConditionalGeneration.from_pretrained("openai/whisper-base", local_files_only=True,
                                                            attn_implementation="eager").eval()
    result = []
    for item in json.load(sys.stdin):
        try:
            result.append(align(model, processor, item))
        except (ValueError, TypeError, KeyError, wave.Error, EOFError):
            result.append(None)
    json.dump(result, sys.stdout)
