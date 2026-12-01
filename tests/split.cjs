const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const split = vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../web/split.js"),"utf8")+"\nsplitScript");
const cases = [
  ["মো. রাশেদ এলেন।চলুন!",["মো. রাশেদ এলেন।","চলুন!"]],
  ["  এক\r\n\r\nদুই\n তিন  ",["এক","দুই","তিন"]],
  ["Dr. Noor paid ৳১,২৫০.৫০. Next?",["Dr. Noor paid ৳১,২৫০.৫০.","Next?"]],
  ["Open reel.v2.mp4. Go to example.com!",["Open reel.v2.mp4.","Go to example.com!"]],
  ["“শুনুন!” তারপর বলুন… ঠিক?",["“শুনুন!”","তারপর বলুন…","ঠিক?"]],
  ["ডা. লীনা ০১.১২.২০২৬ তারিখে আসবেন।",["ডা. লীনা ০১.১২.২০২৬ তারিখে আসবেন।"]],
  ["e.g. use AI. Done.",["e.g. use AI.","Done."]],
  ["\n  \r\n",[]],["কি?!হ্যাঁ॥",["কি?!","হ্যাঁ॥"]]
];
for(const [input,expected] of cases) assert.deepEqual([...split(input)],expected);
console.log("PASS "+cases.length+" splitter cases");