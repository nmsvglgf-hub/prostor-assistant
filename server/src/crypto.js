// Криптография ядра: хеш паролей, шифрование персональных данных, слепой индекс для поиска.
// Только node:crypto — без внешних библиотек.
import { scrypt as scryptCb, randomBytes, randomInt, timingSafeEqual, createCipheriv, createDecipheriv, createHmac, createHash, hkdfSync } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb);
const N = 2 ** 15, R = 8, P = 1, KEYLEN = 64, MAXMEM = 64 * 1024 * 1024;

// Пароль хранится как хеш scrypt: обратить его нельзя, даже имея доступ к базе и ключам.
export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scrypt(password.normalize('NFKC'), salt, KEYLEN, { N, r: R, p: P, maxmem: MAXMEM });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function verifyPassword(password, stored) {
  const [kind, n, r, p, salt, hash] = String(stored).split('$');
  if (kind !== 'scrypt') return false;
  const expected = Buffer.from(hash, 'base64');
  const got = await scrypt(password.normalize('NFKC'), Buffer.from(salt, 'base64'), expected.length, { N: +n, r: +r, p: +p, maxmem: MAXMEM });
  return timingSafeEqual(got, expected);
}

// Пароль, который система выдаёт при регистрации: без похожих символов (0/O, 1/l/I).
const ALPHABET = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function generatePassword(length = 12) {
  let s = '';
  for (let i = 0; i < length; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return s;
}

export const newToken = () => randomBytes(32).toString('base64url');
export const sha256 = (s) => createHash('sha256').update(s).digest('hex');

// Шифр данных: один главный ключ (32 байта) → отдельные ключи для шифрования и для индекса.
export function makeCipher(masterKey) {
  const master = Buffer.from(masterKey, 'base64');
  if (master.length !== 32) throw new Error('Главный ключ должен быть 32 байта в base64 (PA_DATA_KEY)');
  const encKey = Buffer.from(hkdfSync('sha256', master, Buffer.alloc(0), 'pa-enc-v1', 32));
  const idxKey = Buffer.from(hkdfSync('sha256', master, Buffer.alloc(0), 'pa-idx-v1', 32));
  return {
    encrypt(text) {
      if (text == null || text === '') return null;
      const iv = randomBytes(12);
      const c = createCipheriv('aes-256-gcm', encKey, iv);
      const ct = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
      return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), ct.toString('base64')].join('.');
    },
    decrypt(blob) {
      if (!blob) return null;
      const [v, iv, tag, ct] = blob.split('.');
      if (v !== 'v1') throw new Error('Неизвестная версия шифра');
      const d = createDecipheriv('aes-256-gcm', encKey, Buffer.from(iv, 'base64'));
      d.setAuthTag(Buffer.from(tag, 'base64'));
      return Buffer.concat([d.update(Buffer.from(ct, 'base64')), d.final()]).toString('utf8');
    },
    // Слепой индекс: по нему ищем пользователя по почте/телефону, не храня их открыто
    index: (text) => (text ? createHmac('sha256', idxKey).update(String(text)).digest('hex') : null)
  };
}

export function normalizeEmail(s) {
  const e = String(s || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) ? e : null;
}

// Российский номер: 11 цифр, начинается с 7 (8 в начале заменяем на 7)
export function normalizePhone(s) {
  let d = String(s || '').replace(/\D/g, '');
  if (d.length === 10) d = '7' + d;
  if (d.length === 11 && d[0] === '8') d = '7' + d.slice(1);
  return /^7\d{10}$/.test(d) ? d : null;
}

export const generateCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0');
