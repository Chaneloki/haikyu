import test from "node:test";
import assert from "node:assert/strict";
import { CharacterEngine, initial } from "../server/engine.ts";
import { localTime, everyday } from "../server/hinata.ts";
function setup() {
  const e = new CharacterEngine(":memory:");
  return {
    e,
    say(t: string) {
      e.atomic(() => e.chat(t));
      const row = e.db
        .prepare("select * from messages order by rowid desc limit 1")
        .get()!;
      assert.match(String(row.japanese), /[ぁ-んァ-ン]/);
      return String(row.translation);
    },
  };
}
test("職業設定可以還原或改寫，不強制隊伍或關係", () => {
  const { e, say } = setup();
  assert.equal(e.profile().profile.初始關係, "");
  assert.match(say("介紹自己"), /黑狼/);
  assert.match(say("你幾歲？"), /22/);
  assert.match(say("你生日係邊日？"), /6 月 21/);
  e.publish({ ...initial, 原作時間線: "高中", 人生階段及身份: "烏野" });
  assert.doesNotMatch(say("介紹自己"), /黑狼/);
});
test("兩段接梗、記憶提問與需要安靜時的優先次序", () => {
  const { e, say } = setup();
  assert.match(say("我今日跑咗三步"), /第四步/);
  e.set("model", "mock-brief");
  assert.match(say("因為到咗喇"), /啱啱好/);
  assert.match(say("早餐食咩？"), /豉油/);
  assert.match(say("落飯度"), /最後食/);
  assert.match(say("練波好攰，唔想講住"), /唔問/);
  say("我鍾意排球");
  assert.match(say("記得我鍾意咩？"), /排球/);
});
test("本地時鐘按時區運算，不套用現實年份", () => {
  const time = localTime(initial, new Date("2026-12-13T15:15:00Z"));
  assert.equal(time?.time, "00:15");
  assert.match(everyday("做緊咩", undefined, time?.period, 1)![1], /被竇/);
  assert.equal(localTime({ ...initial, 角色時區: "invalid" }), undefined);
});
test("隊友、對手及巴西經歷有獨立回應", () => {
  const { say } = setup();
  assert.match(say("影山呢？"), /接發/);
  assert.match(say("同木兔練波點呀？"), /最後一球/);
  assert.match(say("宮侑呢？"), /托/);
  assert.match(say("巴西練波呢？"), /沙地/);
});
