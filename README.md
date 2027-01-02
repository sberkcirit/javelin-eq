<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
    <img src="docs/logo-light.svg" alt="" width="128" height="128">
  </picture>
</p>

<h1 align="center">Javelin EQ</h1>

<p align="center">EQ for your headphones, effects for your microphone, and an amp with pedals for your guitar. For Windows, on top of <a href="https://sourceforge.net/projects/equalizerapo/">Equalizer APO</a>.</p>

<p align="center"><a href="https://github.com/sberkcirit/javelin-eq/releases/latest"><b>Download</b></a> · <a href="#install">Install</a> · <a href="#türkçe">Türkçe</a></p>

The app has three pages, and you can use any of them without the others.

## Headphones

Corrects the sound of your headphones. Choose your model and the EQ works on everything you hear, also after you close the window.

![The Headphones page: the original sound, the correction and the result on a graph, with the profiles below](docs/headphones-en.png)

- Presets for about 6,000 headphones, from the OPRA database.
- The graph shows the original sound, the correction and the result. Headphones without an open measurement show only the correction.
- Make your own profile, or import one from AutoEq or Equalizer APO text.
- Safe Headroom keeps the EQ from making the sound clip, and Dry/Wet sets how much of the EQ is used.

## Microphone

Changes how others hear you. The effects run on your Windows microphone, so you don't have to set anything up in the program you talk in.

![The Microphone page: profiles at the top, the effects on the left and the EQ of the chosen profile on the right](docs/microphone-en.png)

- Start from a ready-made voice: Clean, Broadcaster, Vocal performance, Radio, Robot or Deep voice.
- Or build your own from gate, EQ, de-esser, compressor, autotune, pitch, delay, reverb and more, in any order.
- Save your settings as profiles and switch between them with one click.
- Listen to yourself lets you hear your voice with the effects on.

## Instrument

Turns a guitar plugged into your sound card into a full rig, without a real amp. It has its own effects and profiles, and can run at the same time as the microphone.

![The Instrument page: a row of pedals with an amp and a cabinet, and the microphone in front of the cabinet](docs/instrument-en.png)

- Ready-made sounds: Clean guitar, Warm blues solo, Blues, Rock, Metal and Ambience.
- An amp, three cabinets, and pedals such as overdrive, distortion, fuzz, wah, octave, chorus and delay. Drag them into the order you like.
- Move the microphone in front of the cabinet to make the sound brighter or softer.
- A tuner for guitar, with tunings such as Drop D and Open G, and for violin. Nobody else hears you while you tune.

The instrument effects are new and have not been tested with a real guitar yet. If something sounds wrong, please [open an issue](https://github.com/sberkcirit/javelin-eq/issues).

## Install

1. Install [Equalizer APO](https://sourceforge.net/projects/equalizerapo/). In the window that asks for devices, tick the output your headphones use. To use the microphone or the instrument, tick your microphone under the capture devices too.
2. Download and run the [latest release](https://github.com/sberkcirit/javelin-eq/releases/latest). The installer is not signed, so Windows may show a warning.

Then turn on what you need:

- **Headphones:** choose your headphones at the top left.
- **Microphone:** open the Microphone page. If it says the effects are not on a microphone yet, press **Choose microphone** and tick yours. Pick a ready-made voice with **+**, then check that the button at the bottom right says **Effects on**. If it says **Effects off**, press it.
- **Instrument:** open the Instrument page and set **Instrument input** to the socket your guitar is in. Choose a sound, then turn the effects on in the same place. To hear yourself play, turn on **Listen to yourself**.

The app finds new releases on GitHub and installs them when you press Update.

## Sound cards

Developed and tested with a Focusrite audio interface. Other devices that Equalizer APO supports should work too, but have not been tested.

Using a microphone and a guitar at the same time needs an interface with two inputs.

## Development

You need Windows 10 or 11, Rust to build, and Node.js for the tests.

```
cargo build --release
node --test
cargo test
```

The program is built as `target/release/javelin-eq.exe`.

- `ui/`: the interface, in Turkish and English. The EQ maths is in `ui/eq.js`, the microphone and instrument effects are set up in `ui/mic.js`, and translations are in `ui/lang.js`.
- `src/`: the Rust code that writes the settings file and handles the tray icon, listening to yourself and starting with Windows.
- `mic/`: the plug-in that runs the microphone and instrument effects inside Equalizer APO.
- `tools/`: prepares the headphone and measurement data (first `build-opra.mjs`, then `build-measurements.mjs`), builds the installer (`package.mjs`) and publishes it (`release.mjs`).

## License

The code is under the [MIT](LICENSE) license. The sources and licenses of the data are in [NOTICE.md](NOTICE.md).

---

# Türkçe

Kulaklığın için EQ, mikrofonun için efektler, gitarın için amfi ve pedallar. Windows’ta, [Equalizer APO](https://sourceforge.net/projects/equalizerapo/) üzerinde çalışır.

Programda üç sayfa var. İstediğini ötekiler olmadan da kullanabilirsin.

## Kulaklık

Kulaklığının sesini düzeltir. Modelini seçersin, EQ duyduğun her şeyde çalışır. Pencereyi kapatsan da arkada devam eder.

![Kulaklık sayfası: grafikte normal hali, düzeltme ve son hali, altında profiller](docs/headphones-tr.png)

- OPRA veritabanından yaklaşık 6.000 kulaklık için hazır ayar.
- Grafikte kulaklığın normal hali, yapılan düzeltme ve son hali görünür. Açık ölçümü olmayan kulaklıklarda yalnızca düzeltme görünür.
- Kendi profilini yapabilir ya da AutoEq ve Equalizer APO metninden alabilirsin.
- Safe Headroom, EQ yüzünden sesin taşmasını önler. Dry/Wet, EQ’nun ne kadarının uygulanacağını belirler.

## Mikrofon

Karşı tarafın seni nasıl duyduğunu değiştirir. Efektler Windows’taki mikrofonunda çalışır, konuştuğun programda ayrıca bir şey ayarlaman gerekmez.

![Mikrofon sayfası: üstte profiller, solda efektler, sağda seçili profilin EQ’su](docs/microphone-tr.png)

- Hazır bir sesle başla: Temiz, Yayıncı, Vokal performans, Radyo, Robot ya da Kalın ses.
- Ya da kendin kur: gate, EQ, S yumuşatma, compressor, autotune, kalın / ince ses, delay, reverb ve daha fazlası, istediğin sırayla.
- Ayarlarını profil olarak kaydet, tek tıkla aralarında geç.
- Kendini dinle ile sesini efektli haliyle duyarsın.

## Enstrüman

Ses kartına taktığın gitarı, gerçek bir amfi olmadan amfili ve pedallı çalmanı sağlar. Efektleri ve profilleri ayrıdır, mikrofonla aynı anda çalışabilir.

![Enstrüman sayfası: sırayla pedallar, amfi ve kabin, altta kabinin önündeki mikrofon](docs/instrument-tr.png)

- Hazır sesler: Temiz gitar, Sıcak blues solo, Blues, Rock, Metal ve Ambiyans.
- Amfi, üç kabin ve overdrive, distortion, fuzz, wah, oktav, chorus, delay gibi pedallar. Sürükleyerek sıralarsın.
- Kabinin önündeki mikrofonun yerini değiştirerek sesi parlatır ya da yumuşatırsın.
- Drop D ve Open G gibi akortları da olan gitar akort aleti. Keman için de var. Akort yaparken karşı taraf seni duymaz.

Enstrüman efektleri yeni, gerçek bir gitarla henüz denenmedi. Kötü gelen bir şey olursa [buradan yazabilirsin](https://github.com/sberkcirit/javelin-eq/issues).

## Kurulum

1. [Equalizer APO](https://sourceforge.net/projects/equalizerapo/)’yu kur. Cihazları soran pencerede kulaklığının takılı olduğu çıkışı işaretle. Mikrofonu ya da enstrümanı da kullanacaksan kayıt cihazlarından mikrofonunu da işaretle.
2. [Son sürümü](https://github.com/sberkcirit/javelin-eq/releases/latest) indirip çalıştır. Kurulum dosyası imzalı değil, Windows uyarı gösterebilir.

Sonra kullanacaklarını aç:

- **Kulaklık:** Sol üstten kulaklığını seç.
- **Mikrofon:** Mikrofon sayfasını aç. Efektlerin henüz bir mikrofona takılı olmadığını söylerse **Mikrofon seç**’e basıp mikrofonunu işaretle. **+** ile hazır bir ses seç, sonra sağ alttaki düğmede **Efektler açık** yazdığına bak. **Efektler kapalı** yazıyorsa düğmeye bas.
- **Enstrüman:** Enstrüman sayfasını aç, **Enstrüman girişi**’nden gitarının takılı olduğu girişi seç. Bir ses seç, sonra efektleri aynı yerden aç. Çaldığını duymak için **Kendini dinle**’yi aç.

Program yeni sürümleri GitHub’dan kendisi bulur, Güncelle düğmesine basınca kurar.

## Ses kartları

Focusrite ses kartıyla geliştirildi ve denendi. Equalizer APO’nun desteklediği başka cihazlarda da çalışması beklenir, ama onlarda denenmedi.

Mikrofonla gitarı aynı anda kullanmak için iki girişli bir ses kartı gerekir.

## Geliştirme

Windows 10 ya da 11, derlemek için Rust, testler için Node.js gerekir. Komutlar [yukarıda](#development).

- `ui/`: arayüz (Türkçe ve İngilizce). EQ hesapları `ui/eq.js`, mikrofon ve enstrüman efektlerinin ayarları `ui/mic.js`, çeviriler `ui/lang.js` içinde.
- `src/`: ayar dosyasını yazan, tepsi simgesini, kendini dinlemeyi ve Windows ile başlatmayı yöneten Rust kodu.
- `mic/`: mikrofon ve enstrüman efektlerini Equalizer APO içinde çalıştıran eklenti.
- `tools/`: kulaklık ve ölçüm verisini hazırlar (önce `build-opra.mjs`, sonra `build-measurements.mjs`), kurulum dosyasını yapar (`package.mjs`) ve yayınlar (`release.mjs`).

## Lisans

Kod [MIT](LICENSE) lisanslı. Verilerin kaynağı ve lisansları [NOTICE.md](NOTICE.md) içinde.
