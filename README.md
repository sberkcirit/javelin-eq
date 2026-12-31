# Javelin EQ

Windows için sade bir kulaklık EQ programı. Kulaklığını seçersin, EQ arkada çalışır. Sesi [Equalizer APO](https://sourceforge.net/projects/equalizerapo/) işler, Javelin EQ onun ayar dosyasını yazar.

*A simple headphone EQ for Windows on top of Equalizer APO, with presets for about 6,000 headphones. The interface is available in English and Turkish.*

Mikrofonuna da efekt ekleyebilir: gate, EQ, compressor, delay, reverb, autotune ve daha fazlası. Gitar için amfi, pedallar ve akort aleti de var. *It can also put effects on your microphone: gate, EQ, compressor, delay, reverb, autotune and more, plus an amp, pedals and a tuner for guitar.*

Focusrite ses kartıyla geliştirildi ve denendi. Equalizer APO’nun desteklediği başka kartlarda da çalışması beklenir, ama onlarda denenmedi. Mikrofonla gitarı aynı anda kullanmak için iki girişli bir ses kartı gerekir. *Developed and tested with a Focusrite audio interface. Other devices that Equalizer APO supports should work too, but have not been tested. Using a microphone and a guitar at the same time needs an interface with two inputs.*

## Kurulum / Install

1. [Equalizer APO](https://sourceforge.net/projects/equalizerapo/)’yu kur, kulaklığının takılı olduğu çıkışı işaretle. *Install Equalizer APO and tick the output your headphones use.*
2. [Son sürümü](https://github.com/sberkcirit/javelin-eq/releases/latest) indirip çalıştır. *Download and run the latest release.*

Kurulum dosyası imzalı değil, Windows ilk açılışta uyarı gösterebilir. *The installer is not signed, so Windows may show a warning.*

Program yeni sürümleri GitHub’dan kendisi bulur, Güncelle düğmesine basınca kurar. *The app finds new releases on GitHub and installs them when you press Update.*

## Geliştirme

- Windows 10 ya da 11
- Derlemek için Rust, testler için Node.js

### Derleme ve test

```
cargo build --release
node --test
cargo test
```

Program `target/release/javelin-eq.exe` olarak çıkar.

### Yapı

- `ui/`: arayüz (Türkçe ve İngilizce). EQ hesapları `ui/eq.js`, çeviriler `ui/lang.js` içinde.
- `src/`: ayar dosyasını yazan, tepsi simgesini ve Windows ile başlatmayı yöneten Rust kodu.
- `tools/`: kulaklık ve ölçüm verisini hazırlar (önce `build-opra.mjs`, sonra `build-measurements.mjs`), kurulumu yapar (`package.mjs`) ve yayınlar (`release.mjs`).

## Lisans

Kod [MIT](LICENSE) lisanslı. Verilerin kaynağı ve lisansları [NOTICE.md](NOTICE.md) içinde.
