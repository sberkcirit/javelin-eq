// The interface is written in Turkish; EN maps every Turkish text to its English version.
// test/lang.test.mjs fails if a text in index.html or app.js is missing here.
export const EN = {
  // window
  "Simge durumuna küçült": "Minimize", "Ekranı kapla": "Maximize", "Kapat": "Close",
  "Ayarlar": "Settings", "Profiller": "Profiles", "Ses seviyesi, dB": "Volume, dB",
  // headphone picker
  "Kulaklığını seç": "Choose your headphones", "Marka ya da model yaz": "Type a brand or model", "Kulaklık ara": "Search headphones", "Markalar": "Brands", "Standart": "Standard", "Tür": "Type", "Hepsi": "All", "Sonuç yok": "No results",
  "Kulak içi": "In-ear", "Kulak üstü": "Over-ear", "Kulağa oturan": "On-ear", "Klasik kulakiçi": "Earbuds",
  "Kulaklık listesi açılamadı.": "Could not open the headphone list.",
  "İlk {n} kulaklık görünüyor. Aradığın yoksa adını yaz.": "Showing the first {n} headphones. If yours is missing, type its name.",
  // settings
  "Uygulamaya dön": "Back to the app", "Genel": "General", "Değişiklik geçmişi": "What’s new", "Hakkında": "About",
  "Dil": "Language", "Tema": "Theme",
  "Koyu gri": "Dark gray", "Koyu gri · Mavi": "Dark gray · Blue", "Yeşil": "Green", "Mürdüm": "Plum", "Turkuaz": "Turquoise",
  "Turkuaz · Altın": "Turquoise · Gold", "Galatasaray · Sarı kırmızı": "Galatasaray · Yellow and red",
  "Ses": "Sound", "Ses çıkışını değiştir": "Change sound output",
  "{x} çalışıyor": "Running on {x}", "{x} kapalı": "Turned off on {x}", "Hiçbir çıkışta çalışmıyor": "Not running on any output",
  "Sesi eşitle": "Match loudness", "EQ açıkken de kapalıyken de ses aynı yükseklikte kalır.": "The sound stays equally loud with the EQ on or off.",
  "Program": "App", "Windows ile başlat": "Start with Windows",
  "Bilgisayar açılınca sessizce sağ alttaki simgelerin yanında bekler.": "Waits quietly next to the clock when the computer starts.",
  // about
  "Kulaklıklar ve EQ profilleri": "Headphones and EQ profiles",
  "OPRA, kulaklıkları ve onlara uygun EQ ayarlarını toplayan, toplulukça hazırlanan açık bir veritabanıdır. Logoya tıklayınca sayfası açılır. Lisansı CC BY-SA 4.0. Her profilin altında onu hazırlayanın adı yazar.":
    "OPRA is an open, community-made database of headphones and EQ settings for them. Click the logo to open its page. License: CC BY-SA 4.0. Every profile shows the name of its author.",
  "Ölçümler": "Measurements",
  "Kulaklıkların normal hali AutoEq projesinden gelir (MIT lisansı, Jaakko Pasanen). Ölçenin adı grafiğin altında yazar.":
    "The original sound of the headphones comes from the AutoEq project (MIT license, Jaakko Pasanen). The name under the graph is who measured them.",
  "Ses motoru": "Sound engine", "Sesi Equalizer APO işler. Javelin EQ onun ayar dosyasını yazar.": "Equalizer APO processes the sound. Javelin EQ writes its settings file.",
  "Kaynak kodu": "Source code", "GitHub’da aç": "Open on GitHub",
  "Javelin EQ açık kaynaklıdır (MIT lisansı). Yeni sürüm var mı diye yalnızca GitHub’a bakar.": "Javelin EQ is open source (MIT license). It only contacts GitHub, to see whether there is a new version.",
  // updates
  "Güncelle": "Update", "İndiriliyor…": "Downloading…", "Güncellemeleri denetle": "Check for updates", "Güncelle ve yeniden başlat": "Update and restart",
  "Sürüm {x}": "Version {x}", "Denetleniyor…": "Checking…", "Program güncel.": "You have the latest version.", "Sürüm {x} hazır.": "Version {x} is ready.",
  "Güncelleme bilgisi geçersiz.": "The update information is not valid.", "Güncelleme bilgisi alınamadı": "Could not get the update information",
  "Güncellemeler denetlenemedi. Bağlantını kontrol edip tekrar dene.": "Could not check for updates. Check your connection and try again.",
  "Güncelleme indirilemedi. Bağlantını kontrol edip tekrar dene.": "Could not download the update. Check your connection and try again.",
  "Güncelleme kaydedilemedi": "Could not save the update", "İndirilen güncelleme doğrulanamadı, kurulmadı.": "The downloaded update could not be verified and was not installed.",
  "Kurulum başlatılamadı": "Could not start the installer",
  // profiles
  "Dry/Wet": "Dry/Wet",
  "Grafiğin altındaki çizgi adları kendi satırında duruyor.": "The names of the lines under the graph have a row of their own.",
  "Küçük pencerede grafikteki sayılar sıkışmıyor.": "The numbers on the graph no longer crowd in a small window.",
  "Dry/Wet artık ses seviyesini değiştirmiyor.": "Dry/Wet no longer changes the volume.",
  "Kulaklık seçimi sadeleşti. Bir modelin sürümleri tek satırda toplanıyor.": "Choosing headphones is simpler. The versions of a model are gathered in one row.",
  "Galatasaray temasında grafikteki mavi çizgi kırmızı oldu.": "The blue line on the graph is red in the Galatasaray theme.",
  "Yeni sürüm çıkınca Güncelle düğmesi program açıkken de kendiliğinden beliriyor.": "The Update button now also shows up by itself while the app is open.",
  "Safe noktasının üstü, Safe Headroom açıkken de kırmızı görünüyor.": "The part above the Safe point is red with Safe Headroom on too.",
  "Ayarlar ve kulaklık seçimi yumuşakça açılıp kapanıyor.": "Settings and the headphone page now fade in and out.",
  "Kulaklık seçimi de Ayarlar gibi bütün pencereyi kaplıyor. Solda en bilinenleri logolarıyla başta olmak üzere markalar, üstte kulak içi ve kulak üstü gibi türler var.": "Choosing headphones now fills the whole window, like Settings, with brands on the left, best known first with their logos, and types such as in-ear and over-ear at the top.",
  "Dry/Wet eklendi: EQ’nun ne kadarının uygulanacağını seçiyorsun. Çift tıklayınca %100’e dönüyor.": "Added Dry/Wet: choose how much of the EQ is used. Double-click to go back to 100%.",
  "Safe Headroom": "Safe Headroom", "Açık": "On", "Kapalı": "Off",
  "En alta Safe Headroom anahtarı eklendi. Açıkken ses Safe noktasını geçemiyor, EQ yüzünden taşmıyor. Kapatınca en üste kadar açabilirsin.": "Added a Safe Headroom switch at the bottom. While it is on, the volume cannot go above the Safe point and the EQ cannot make the sound clip. Turn it off to go all the way up.",
  "In": "In", "Out": "Out",
  "Önerilen": "Recommended", "Senin profilin": "Your profile", "Oluştur": "Create",
  "Boş profil": "Empty profile", "Metinden al": "Import from text", "Profilim": "My profile", "Yeni profil": "New profile", "{x} kopya": "{x} copy",
  "EQ yok": "No EQ", "Düz": "Flat", "RME forumu": "RME forum",
  "“{x}” silindi.": "“{x}” deleted.", "Geri al": "Undo", "EQ açık": "EQ on", "EQ kapalı": "EQ off",
  // editor
  "Profil adı": "Profile name", "Ön kazanç": "Preamp", "Ön kazanç, dB": "Preamp, dB", "Otomatik": "Automatic", "Bant ekle": "Add band", "Sil": "Delete",
  "Kopyala ve düzenle": "Copy and edit", "Tür": "Type", "Frekans": "Frequency", "Kazanç": "Gain", "Frekans, Hz": "Frequency, Hz", "Kazanç, dB": "Gain, dB",
  "Bant açık": "Band on", "Kaldır": "Remove", "Henüz bant yok. “Bant ekle” ile başla.": "No bands yet. Start with “Add band”.",
  "Tepe": "Peak", "Alt raf": "Low shelf", "Üst raf": "High shelf", "Alçak geçiren": "Low pass",
  // graph
  "Normal hali": "Original", "Düzeltme": "Correction", "Son hali": "Result",
  "Bu kulaklığın açık ölçümü yok, sadece düzeltme görünüyor.": "There is no open measurement of these headphones, so only the correction is shown.",
  // import
  "Metinden profil al": "Import a profile from text", "Ad": "Name", "AutoEq ya da Equalizer APO metni": "AutoEq or Equalizer APO text", "Vazgeç": "Cancel", "Profili ekle": "Add profile",
  "Bu satır desteklenmiyor: {x}": "This line is not supported: {x}",
  "Metinde filtre bulamadım. “Filter” ile başlayan satırlar olmalı.": "No filters found in the text. It needs lines starting with “Filter”.",
  // right-click menu
  "İncele": "Inspect", "EQ’yu kopyala": "Copy EQ", "Kopyalandı": "Copied", "Kopyalanamadı": "Could not copy",
  // messages; the ones from Rust come as "text: detail"
  "Tekrar dene": "Try again", "Çıkış seç": "Choose output", "Uygula": "Apply", "Seçili EQ henüz uygulanmadı.": "The selected EQ is not applied yet.",
  "EQ hiçbir ses çıkışında kurulu değil. Kulaklığını taktığın çıkışı işaretle.": "The EQ is not installed on any sound output. Tick the one your headphones are plugged into.",
  "Equalizer APO bulunamadı.": "Equalizer APO was not found.", "Equalizer APO’nun seçim penceresi bulunamadı.": "Equalizer APO’s selection window was not found.",
  "Seçim penceresi açılamadı": "Could not open the selection window", "Ayar dosyası okunamadı": "Could not read the settings file",
  "Profiller okunamadı": "Could not read the profiles", "Profil dosyası bozuk": "The profile file is damaged",
  "Ayar dosyası yazılamadı": "Could not write the settings file", "Windows ile başlatma ayarlanamadı": "Could not change starting with Windows",
  // tray
  "Aç": "Open", "Çık": "Quit",
  // changelog
  "Eklenen özellikleri ve yapılan düzeltmeleri tarih sırasıyla gör.": "New features and fixes, newest first.",
  "29 Aralık 2026": "29 December 2026",
  "Program kendini güncelleyebiliyor. Yeni sürüm çıkınca üstte Güncelle düğmesi beliriyor.": "The app can update itself. When there is a new version, an Update button appears at the top.",
  "Javelin EQ açık kaynak oldu. Kodun bağlantısı Hakkında bölümünde.": "Javelin EQ is now open source. The link to the code is in About.",
  "Uygulama artık İngilizce de kullanılabiliyor. Dili Ayarlar’dan seçebilirsin.": "The app is now available in English too. Choose the language in Settings.",
  "Ses çıkışını değiştiren düğmenin verdiği hata düzeltildi.": "Fixed the error shown by the button that changes the sound output.",
  "Silinen bir profili geri alınca, arada yaptığın ses ayarı artık kaybolmuyor.": "Undoing a deleted profile no longer loses volume changes made in between.",
  "A/B karşılaştırma kaldırıldı.": "Removed the A/B comparison.",
  "Metinden profil alırken desteklenmeyen komutlar sessizce atlanmıyor, hangi satır olduğu yazıyor.": "Importing from text no longer skips unsupported commands silently; it names the line.",
  "Programın adı Javelin EQ oldu, yeni bir ikonu var.": "The app is now called Javelin EQ and has a new icon.",
  "Kulaklığın bütün profilleri artık grafiğin altında, tıklayınca geçiyor. Kendi profilin için listenin en altındaki Oluştur’a bas.": "All profiles of your headphones are now under the graph; click one to switch. To make your own, use Create at the end of the list.",
  "In ve Out göstergeleri eklendi: EQ’ya giren ve EQ’dan çıkan ses. Ses taşarsa Out kırmızı yanar, üstüne basınca söner.": "Added In and Out meters: the sound entering and leaving the EQ. Out lights red if the sound clips; press it to clear.",
  "Ses çubuğu sürüklerken hep Safe noktasına yapışıyor, fare tekerleği 0,1 dB’lik ince ayar yapıyor. Çift tıklayınca tam o noktaya gidiyor.": "Dragging the volume slider always snaps to the Safe point, and the mouse wheel does fine steps of 0.1 dB. Double-click to go exactly there.",
  "Sağa ses çubuğu eklendi. Profilin güvenli noktasına (Safe) yapışır, üstüne çıkarsan ses taşabilir.": "Added a volume slider on the right. It snaps to the profile’s safe point (Safe); above it the sound may clip.",
  "EQ’yu açıp kapatan düğme büyüdü ve sağ alta geçti.": "The button that turns the EQ on and off is bigger and moved to the bottom right.",
  "EQ’nun çalıştığı ses çıkışı Ayarlar’a taşındı, oradan değiştirebilirsin.": "The sound output the EQ runs on moved to Settings, where you can change it.",
  "Sol üstten sadece kulaklık seçiliyor, profiller aşağıdaki listede.": "The top left now only chooses the headphones; profiles are in the list below.",
  "Ayrıntılar düğmesi kalktı. Bant sayılarını görmek için sağ tıklayıp İncele’ye bas.": "The Details button is gone. To see the band numbers, right-click and choose Inspect.",
  "Veritabanı ve lisans bilgileri Ayarlar’daki Hakkında bölümüne taşındı.": "Database and license information moved to About in Settings.",
  "Grafiğin altındaki bir çizgi adına tıklayınca o çizgi gizleniyor, tekrar tıklayınca geri geliyor.": "Click a line’s name under the graph to hide that line, and again to bring it back.",
  "EQ’yu kapatınca grafik yerinde kalıyor, sadece düzeltme ve son hali soluklaşıyor.": "Turning the EQ off keeps the graph in place; only the correction and the result fade.",
  "Grafik pencerenin bir kenarından öbürüne yayıldı.": "The graph now runs from edge to edge.",
  "Sağ tıklayınca EQ’yu kopyalayabilirsin. Bir profilin üstündeyken o profili kopyalar.": "Right-click to copy the EQ. On a profile, it copies that profile.",
  "Pencereyi kapatınca program sağ alttaki simgelerin yanına iner. Tamamen kapatmak için simgeye sağ tıklayıp Çık’a bas.": "Closing the window keeps the app next to the clock. To quit, right-click its icon and choose Quit.",
  "Ayarlar’a Windows ile başlat eklendi.": "Added Start with Windows to Settings.",
  "Grafikte ya da açıklamada bir çizginin üstüne gelince diğerleri soluklaşıyor.": "Pointing at a line on the graph or in the legend fades the others.",
  "· Daha sade ekran": "· Simpler screen",
  "Ana ekranda yalnızca kulaklığın, EQ anahtarı ve grafik kaldı. EQ, pencereyi kapatsan da arkada çalışır.": "The main screen now has only your headphones, the EQ switch and the graph. The EQ keeps running when you close the window.",
  "Profiller artık kulaklık seçme penceresinde, her kulaklığın altında açılıyor.": "Profiles are now in the headphone picker, under each pair of headphones.",
  "A/B karşılaştırma isteğe bağlı oldu, Ayarlar’dan açılıyor. Kapalıyken Boşluk tuşu EQ’yu açıp kapatır.": "A/B comparison is now optional and is turned on in Settings. While it is off, Space turns the EQ on and off.",
  "Bant sayıları Ayrıntılar düğmesinin arkasına alındı.": "The band numbers moved behind the Details button.",
  "Tam sürümü olan 5 bant, oktav bant ve grafik EQ profilleri listeden çıkarıldı.": "Removed 5-band, octave-band and graphic EQ profiles that also have a full version.",
  "Ayarlar artık bütün pencereyi kaplıyor, değişiklik geçmişi de orada.": "Settings now fill the whole window and include this list of changes.",
  "· Kulaklığın sesi": "· The sound of your headphones",
  "Grafikte kulaklığın normal hali, yapılan düzeltme ve son hali birlikte görünüyor. Ölçümler AutoEq projesinden geliyor.": "The graph shows the original sound, the correction and the result together. Measurements come from the AutoEq project.",
  "Grafiğin altına hangi çizginin ne olduğunu gösteren açıklama eklendi.": "Added a legend under the graph.",
  "· Bütün kulaklıklar": "· All headphones",
  "OPRA veritabanındaki 6.132 kulaklık eklendi. Marka ya da model yazarak arayabilirsin.": "Added the 6,132 headphones in the OPRA database. Search by brand or model.",
  "Her kulaklık son seçtiğin profili hatırlıyor.": "Each pair of headphones remembers the profile you last chose.",
  "HD 600 için oratory1990’ın kendi Harman ayarı eklendi.": "Added oratory1990’s own Harman preset for the HD 600.",
  "· Yeni görünüm": "· New look", "FOD’un tasarımı ve beş teması uygulandı.": "Applied the design and five themes of FOD.",
  "· İlk sürüm": "· First version",
  "Sennheiser HD 600 için EQ profilleri, kendi profilini yapma ve metinden profil alma.": "EQ profiles for the Sennheiser HD 600, making your own profile and importing one from text.",
  "Sesi eşitle: EQ açıkken de kapalıyken de ses aynı yükseklikte kalır.": "Match loudness: the sound stays equally loud with the EQ on or off.",
};

export let lang = "tr";
export const setLang = (l) => { lang = l === "en" ? "en" : "tr"; };
export function t(text, values = {}) {
  const s = lang === "en" ? EN[text] ?? text : text;
  return s.replace(/\{(\w+)\}/g, (_, k) => values[k]);
}
// "text: detail" from Rust: only the text is ours to translate.
export function tError(message) {
  if (EN[message]) return t(message);
  const [, text, detail] = message.match(/^(.*?)(: [\s\S]*)$/) ?? [, message, ""];
  return t(text) + detail;
}
// Names in the database are Turkish only where the app itself made them.
export const profileName = (p) => (p.builtin && lang === "en" ? t(p.name).replace(/ ölçümü/, " measurement") : p.name);
