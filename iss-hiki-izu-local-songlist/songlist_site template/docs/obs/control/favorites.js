/** お気に入りのデザイン。このブラウザだけに残る（ほかの端末には移らない） */
const KEY = 'izu-obs-favorites';

export function createFavorites(storage = localStorage) {
  const load = () => {
    try {
      const ids = JSON.parse(storage.getItem(KEY));
      return new Set(Array.isArray(ids) ? ids.filter(x => typeof x === 'string') : []);
    } catch (_) { return new Set(); }   // 壊れていたら空から始める
  };
  return {
    key: KEY,
    has: id => load().has(id),
    /** 付け外しする。保存できなければ例外になる */
    toggle(id) {
      const ids = load();   // 別のタブで変えた分を消さないよう、毎回読み直す
      if (!ids.delete(id)) ids.add(id);
      storage.setItem(KEY, JSON.stringify([...ids]));
      return ids.has(id);
    },
  };
}
