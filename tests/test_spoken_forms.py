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
for line, spoken in [
    ("এর মান মাইনাস পাঁচ।", "এর মান মাইনাস पाच।"),
    ("কর্ক গেল পাঁচ মিটার।", "কর্ক্ গেল পাচ্ মিটার।"),
    ("পাঁচ, পাঁচ!", "পাচ্, পাচ্!"),
]:
    assert phrases(line) == [spoken]
    assert cache_input(line).endswith("\n" + spoken)
assert phrases("পাঁচিল।") == ["পাঁচিল।"]
distance = "প্রথম লাইনে মডেল বলল তিন মিটার, আসলে গিয়েছিল পাঁচ।"
decimal = "মাইনাস পাঁচ থেকে হলো মাইনাস পাঁচ দশমিক এক।"
for original in (distance,decimal):
    assert phrases(original) == phrases(unicodedata.normalize("NFD",original))
    assert cache_input(original) != original
assert phrases(distance)[0].endswith("আশোলে গিয়েছিল পাচ্।")
assert phrases(decimal) == ["মাইনাস পাচ্ থেকে হলো", "মাইনাস পাচ্ দশমিক এক।"]
for script,spoken in [
    ("আটাশবারে নামল নয়ে।", "আটাশ বারে নাম্‌লো নোয়ে।"),
    ("এটাই batch update।", "এটাই ব্যাচ্‌আপডেইট।"),
    ("দুই শট দেখে", "दुई শট্ দেখে"),
    ("len দিয়ে", "লেন দিয়ে"),
    ("update।", "আপডেইট।"),
    ("max শূন্য", "ম্যাক্স শূন্য"),
    ("sum দিয়ে শূন্য আর দুই যোগ করি।", "साम्म् দিয়ে শূন্য আর দুই যোগ করি।"),
]:
    assert phrases(script) == [spoken]
    assert cache_input(script) != script
assert phrases("len বলছে লিস্টে দুটো সংখ্যা।") == ["লেন বোল্‌ছে", "লিস্টে দুটো সংখ্যা।"]
for identifier in ("length","maximum", "summary", "updated", "batch_size", "max_value"):
    assert cache_input(identifier) == identifier
print("Episode reading and cache regression cases passed")
