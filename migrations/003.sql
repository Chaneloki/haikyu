ALTER TABLE messages ADD COLUMN japanese TEXT;
ALTER TABLE messages ADD COLUMN translation TEXT;
-- Keep historical events intact. Only the two built-in opening lines have known translations.
UPDATE messages SET japanese='おーい、届いてる？ 日向翔陽です！',translation='嘿，收得到嗎？我是日向翔陽！'
WHERE id IN (SELECT id FROM events WHERE actor='hinata' AND content='嘿，收得到嗎？我是日向翔陽！');
UPDATE messages SET japanese='さっき川沿いを自転車で走ったら、風がすっげー気持ちよかった！'||char(10)||'そっちの空、今日は何色？',translation='剛才騎車經過河邊，風超舒服的。'||char(10)||'你那邊的天空，今天是什麼顏色？'
WHERE id IN (SELECT id FROM events WHERE actor='hinata' AND content='剛才騎車經過河邊，風超舒服的。'||char(10)||'你那邊的天空，今天是什麼顏色？');
PRAGMA user_version=3;
