# Javelin EQ

Windows için sade bir kulaklık EQ programı. Kulaklığını seçersin, EQ arkada çalışır. Sesi [Equalizer APO](https://sourceforge.net/projects/equalizerapo/) işler, Javelin EQ onun ayar dosyasını yazar.

## Gerekenler

- Windows 10 ya da 11
- Equalizer APO, kulaklığın takılı olduğu çıkışa kurulmuş olarak
- Derlemek için Rust, testler için Node.js

## Derleme ve test

```
cargo build --release
node --test
cargo test
```

Program `target/release/javelin-eq.exe` olarak çıkar.

## Yapı

- `ui/`: arayüz (Türkçe ve İngilizce). EQ hesapları `ui/eq.js`, çeviriler `ui/lang.js` içinde.
- `src/`: ayar dosyasını yazan, tepsi simgesini ve Windows ile başlatmayı yöneten Rust kodu.
- `tools/`: kulaklık ve ölçüm verisini hazırlar. Önce `build-opra.mjs`, sonra `build-measurements.mjs` çalışır.

Verilerin kaynağı ve lisansları [NOTICE.md](NOTICE.md) içinde.
