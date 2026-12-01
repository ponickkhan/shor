"""Regression cases for Episode 6 voice cues and existing sentence caches."""
from pathlib import Path
import sys
import unicodedata

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from episode_readings import cache_input, phrases

for text in ["রান দিই।","কোনো শটের কথা।","পঁচানব্বই।","তোমার অর্ডারে বলল, বারো মিনিট।"]:
    assert cache_input(text) == text
for text in ["কর্ক পড়ল।","হিসাবটাই বুঝলাম।","কোন শটের ভুল?","বানিয়ে লিখেছি।","জায়গাটা পার হবে।","কম ধরেছে।"]:
    assert cache_input(text)!=text
    assert phrases(text)==phrases(unicodedata.normalize("NFD",text))
assert len(phrases("এখন বদলাব একটা সংখ্যাই, বায়াস।"))==2
assert len(phrases("জায়গাটা দেখো, এবার।"))==1
assert phrases("দেখেন কাণ্ড, কর্ক পড়ল লাইনের ভেতরে!") == ["দেখেন কান্ডো!", "কর্ক্ পড়লো লাইনের ভেতরে!"]
opening, finish = phrases("এই যে shots লিখেছি, চার আর পাঁচ এক জোড়া।")
assert opening == "এই যে shots लिखेछी"
assert "পাচ্" in finish and "ঁ" not in finish
assert "ঁ" in phrases("কর্ক গেল পাঁচ মিটার।")[0]
print("Episode reading and cache regression cases passed")
