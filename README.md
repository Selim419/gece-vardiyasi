# Gece Vardiyası

Tarayıcıda oynanan, 1-4 kişilik 3B santral oyunu. Yedi gece boyunca reaktörü çalıştır, arızalara koş, Cemal'i oyala, dördüncü gecede tokamağı yak.

Oyna: https://selim419.github.io/gece-vardiyasi/

- **Tek başına:** ikinci kişi yapay ekip arkadaşı Cemal'dir.
- **Birlikte:** "Oda kur", altı harfli kodu paylaş. Tarayıcılar WebRTC ile doğrudan bağlanır; yalnız birbirlerini bulmak için PeerJS'in herkese açık sunucusu ve bir STUN sunucusu kullanılır. Odadakiler birbirinin IP adresini görebilir. Aktarma sunucusu yoktur, bazı ağlarda bağlantı kurulamayabilir.

## Yerelde çalıştırma
`node tests/serve.mjs` ve ardından http://127.0.0.1:8782

## Testler
Her yayından önce `node tests/stamp.mjs` çalıştır: dosya adreslerine sürüm ekler, tarayıcı eski dosyayı yenisiyle karıştıramaz.

`node tests/plant.mjs`, `node tests/fusion.mjs`, `node tests/events.mjs`, `node --test tests/net.test.mjs`. Tarayıcı testleri: `node tests/tabs.mjs tests/duo.mjs 2`, `node tests/tabs.mjs tests/crew.mjs 4`, `node tests/tabs.mjs tests/solo.mjs 2`.

## Kaynaklar
three.js ve PeerJS (MIT, lisansları `lib/` içinde). Hızlı açılış modelleri (`models/`) `blender/` altındaki betiklerle, ayrıntılı modeller (`models/hd/`) yine Blender'da bu oyun için üretildi. Bütün sesler ve müzik kodla üretilir.
