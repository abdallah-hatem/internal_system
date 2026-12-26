/**
 * The store's guides (owner 2026-12-27: "I need all best things for SEO"): what riders ask before they buy, answered in
 * our own words. Every figure about a product is the one on its own page; no prices, and nothing about what is in stock.
 * A guide is plain text as `lib/page-blocks.ts` reads it. Change `updated` when the words change, and not otherwise.
 */
export interface Guide {
  slug: string;
  /** The day the words last changed. */
  updated: string;
  title: { en: string; ar: string };
  /** What a search engine shows under the title, and what the list of guides says about it. */
  description: { en: string; ar: string };
  /**
   * The Arabic words for a search engine alone, where riders type another word than the page says (owner 2026-12-27):
   * the only place here that may say موتوسيكل or موتسيكل, and never both in one text. No page draws them.
   */
  searchAr?: { title?: string; description?: string };
  /** The category it helps to choose from: its products are shown under it. */
  category: string | null;
  body: { en: string; ar: string };
}

export const GUIDES: readonly Guide[] = [
  {
    slug: 'choose-helmet-headset',
    updated: '2026-12-27',
    category: 'bluetooth-headsets',
    title: {
      en: 'How to choose a Bluetooth headset for your helmet',
      ar: 'كيف تختار سماعة بلوتوث لخوذتك',
    },
    description: {
      en: 'Riding alone, with a passenger or with friends? What to check before you buy a helmet headset: intercom, range, battery, rain and fit.',
      ar: 'هل تقود وحدك أم مع راكب خلفك أم مع أصدقائك؟ ما الذي تتحقق منه قبل شراء سماعة للخوذة: الاتصال الداخلي والمدى والبطارية والمطر والتركيب.',
    },
    searchAr: {
      title: 'كيف تختار سماعة لخوذة الموتوسيكل',
      description: 'هل تقود الموتوسيكل وحدك أم مع راكب خلفك أم مع أصدقائك؟ ما الذي تتحقق منه قبل شراء سماعة للخوذة: الاتصال الداخلي والمدى والبطارية والمطر والتركيب.',
    },
    body: {
      en: `Start with one question: who do you want to talk to? The answer decides which headset suits you more than any other detail.

You ride alone
You need calls, music and directions, and nothing else. A simple headset without an intercom does this well, and it costs less.
- Automatic answering lets you take a call without letting go of the bars.
- If you carry a second phone for work, look for a headset that stays connected to two phones.

You ride with a passenger
You need an intercom, but not a long range, because you are both on the same bike. A range of 10 metres is enough.

You ride with friends on other bikes
Look for a rider-to-rider intercom, and read the range with care. A range such as 300 metres is measured in the open, with nothing in the way. Buildings, traffic and bends make it shorter.
- Each rider needs a headset.
- Many headsets talk only to the same model. Ask before you buy if your friend already has another brand.

Battery
Read which hours are meant. The same headset can last a different time for calls, for music and for intercom, and coloured lights use a lot of the charge. If you ride all day, choose the figure for what you do most.

Rain
Look for a rating such as IPX6 on the product page. It means that strong jets of water from any side do not harm it. It does not mean that you can put it under water.

Your helmet
Two things must be there:
- Room for a flat speaker beside each ear, behind the padding.
- An edge at the bottom of the helmet that a clip can grip.
Check both before you order. Most full-face and open-face helmets have them.

Before you ride
Set the volume low enough to hear the traffic around you, and follow the local rules on using headphones while riding.`,
      ar: `ابدأ بسؤال واحد: مع من تريد أن تتحدث؟ فالإجابة تحدد السماعة المناسبة لك أكثر من أي تفصيل آخر.

إذا كنت تقود وحدك
تحتاج إلى المكالمات والموسيقى والاتجاهات فقط. وتكفيك سماعة بسيطة دون اتصال داخلي، وهي أقل تكلفة.
- يتيح لك الرد التلقائي استقبال المكالمة دون أن ترفع يدك عن المقود.
- إذا كنت تحمل هاتفًا ثانيًا للعمل، فابحث عن سماعة تبقى متصلة بهاتفين.

إذا كان معك راكب خلفك
تحتاج إلى اتصال داخلي، لكن دون مدى طويل، لأنكما على الدراجة نفسها. ويكفي مدى 10 أمتار.

إذا كنت تقود مع أصدقاء على دراجات أخرى
ابحث عن اتصال داخلي بين راكبين، واقرأ المدى بعناية. فالمدى مثل 300 متر يُقاس في مكان مفتوح دون عوائق، وتجعله المباني والزحام والمنعطفات أقصر.
- يحتاج كل راكب إلى سماعة.
- كثير من السماعات لا يتصل إلا بالطراز نفسه. فاسأل قبل الشراء إذا كانت لدى صديقك سماعة من علامة أخرى.

البطارية
انتبه إلى نوع الساعات المذكورة. فقد تختلف مدة السماعة نفسها بين المكالمات والموسيقى والاتصال الداخلي، وتستهلك الأضواء الملونة جزءًا كبيرًا من الشحن. وإذا كنت تقود طوال اليوم، فاختر وفق ما تستخدمه أكثر.

المطر
ابحث في صفحة المنتج عن تصنيف مثل IPX6. وهو يعني أن دفعات الماء القوية من أي اتجاه لا تضر السماعة، ولا يعني أنه يمكنك وضعها تحت الماء.

خوذتك
يجب أن يتوفر أمران:
- مكان لسماعة مسطحة بجانب كل أذن خلف البطانة.
- حافة في أسفل الخوذة يمكن للمشبك الإمساك بها.
تحقق من الأمرين قبل الطلب. وهما موجودان في معظم الخوذات المغلقة والمفتوحة.

قبل أن تنطلق
اضبط الصوت على مستوى يسمح لك بسماع حركة المرور من حولك، والتزم بالقواعد المحلية لاستخدام السماعات أثناء القيادة.`,
    },
  },
  {
    slug: 'compare-y20-y30-q58-max',
    updated: '2026-12-27',
    category: 'bluetooth-headsets',
    title: {
      en: 'Y20, Y20 MAX, Y30 or Q58 Max: which one is for you?',
      ar: 'Y20 أم Y20 MAX أم Y30 أم Q58 Max: أيها يناسبك؟',
    },
    description: {
      en: 'Four helmet headsets compared: who each one is for, intercom range, battery hours, radio and water resistance.',
      ar: 'مقارنة بين أربع سماعات للخوذة: لمن تناسب كل واحدة، ومدى الاتصال الداخلي، وساعات البطارية، والراديو، ومقاومة الماء.',
    },
    searchAr: {
      description: 'مقارنة بين أربع سماعات لخوذة الموتوسيكل: لمن تناسب كل واحدة، ومدى الاتصال الداخلي، وساعات البطارية، والراديو، ومقاومة الماء.',
    },
    body: {
      en: `All four clip to the edge of the helmet, have a 1000 mAh battery and bring calls, music and directions to your ears. The difference is who you can talk to, and what you can play without a phone.

Y20, for riding alone
- No intercom.
- Up to 25 hours of talk time with its lights off, and about 10 hours with them on.
- Stays connected to two phones.
- Water resistance: IPX6.

Y20 MAX, for two bikes
- Intercom between two riders, up to 300 m in the open.
- Talks only to another Y20 MAX. The box has one headset, so each rider needs one.
- Music and directions go on while you talk.
- Up to 25 hours of talk time.
- Water resistance: IPX6.

Y30, for you and your passenger
- Intercom up to 10 m, so it suits two people on the same bike.
- It can also link to an ordinary Bluetooth headset from another brand.
- FM radio, a digital display and a light at the front.
- Up to 18 hours of music or calls, and up to 15 hours of intercom.
- Water resistance: IP56.

Q58 Max, for long trips
- Intercom between two riders, up to 300 m in the open.
- You can share what you are listening to with the other rider.
- FM radio, and it plays MP3 files from a memory card up to 32 GB (not included), so you have music where there is no signal.
- An LCD screen shows the volume, the battery and the station.
- Up to 25 hours of calls, or up to 15 hours of intercom.
- Water resistance: IPX6.

In one line each
- Only you: Y20.
- You and a passenger: Y30.
- You and a friend on another bike: Y20 MAX.
- Long roads, radio and music without a phone: Q58 Max.

The hours and distances are the makers' figures. Speed, wind, buildings and volume change them.`,
      ar: `تُثبَّت السماعات الأربع على حافة الخوذة، ولكل منها بطارية بسعة 1000 مللي أمبير، وتنقل المكالمات والموسيقى والاتجاهات إلى أذنيك. والفرق بينها هو مع من يمكنك التحدث، وما الذي يمكنك تشغيله دون هاتف.

سماعة Y20 لمن يقود وحده
- دون اتصال داخلي.
- مدة التحدث حتى 25 ساعة مع إيقاف الأضواء، ونحو 10 ساعات مع تشغيلها.
- تبقى متصلة بهاتفين.
- مقاومة الماء: IPX6.

سماعة Y20 MAX لدراجتين
- اتصال داخلي بين راكبين، حتى 300 متر في الأماكن المفتوحة.
- لا تتصل إلا بسماعة Y20 MAX أخرى. وفي العلبة سماعة واحدة، لذلك يحتاج كل راكب إلى واحدة.
- تستمر الموسيقى والاتجاهات أثناء التحدث.
- مدة التحدث حتى 25 ساعة.
- مقاومة الماء: IPX6.

سماعة Y30 لك وللراكب خلفك
- اتصال داخلي حتى 10 أمتار، لذلك تناسب شخصين على الدراجة نفسها.
- يمكن ربطها أيضًا بسماعة بلوتوث عادية من علامة أخرى.
- راديو FM وشاشة رقمية ومصباح أمامي.
- حتى 18 ساعة من الموسيقى أو المكالمات، وحتى 15 ساعة من الاتصال الداخلي.
- مقاومة الماء: IP56.

سماعة Q58 Max للرحلات الطويلة
- اتصال داخلي بين راكبين، حتى 300 متر في الأماكن المفتوحة.
- يمكنك مشاركة ما تسمعه مع الراكب الآخر.
- راديو FM، وتشغيل ملفات MP3 من بطاقة ذاكرة حتى 32 جيجابايت (غير مرفقة)، فتبقى معك الموسيقى حيث لا توجد شبكة.
- شاشة LCD تعرض مستوى الصوت والبطارية والمحطة.
- حتى 25 ساعة من المكالمات، أو حتى 15 ساعة من الاتصال الداخلي.
- مقاومة الماء: IPX6.

باختصار
- أنت وحدك: Y20.
- أنت وراكب خلفك: Y30.
- أنت وصديق على دراجة أخرى: Y20 MAX.
- الطرق الطويلة والراديو والموسيقى دون هاتف: Q58 Max.

الساعات والمسافات المذكورة هي أرقام الشركات المصنّعة، وتتغير مع السرعة والرياح والمباني ومستوى الصوت.`,
    },
  },
  {
    slug: 'fit-headset-in-helmet',
    updated: '2026-12-27',
    category: 'bluetooth-headsets',
    title: {
      en: 'How to fit a Bluetooth headset in your helmet',
      ar: 'طريقة تركيب سماعة البلوتوث في الخوذة',
    },
    description: {
      en: 'Fit a helmet headset in about ten minutes: the clip, the speakers, the microphone and the first pairing, and what to do when the sound is weak.',
      ar: 'ركّب سماعة الخوذة في نحو عشر دقائق: المشبك والسماعتان والميكروفون والاقتران الأول، وماذا تفعل إذا كان الصوت ضعيفًا.',
    },
    searchAr: {
      title: 'طريقة تركيب سماعة البلوتوث في خوذة الموتوسيكل',
      description: 'ركّب السماعة في خوذة الموتسيكل في نحو عشر دقائق: المشبك والسماعتان والميكروفون والاقتران الأول، وماذا تفعل إذا كان الصوت ضعيفًا.',
    },
    body: {
      en: `It takes about ten minutes and no tools. Charge the headset fully first, and do it at a table, not on the bike.

The clip
- Turn the helmet the way you wear it and find its lower edge on the left side.
- Slide the back clip onto the edge, between the shell and the padding, until it does not move.
- Attach the main unit to the clip and turn your head as if you are looking behind you. The unit must not touch your shoulder.

The speakers
- Pull the cheek padding back a little and find the hollow beside each ear.
- Put a speaker in each hollow, facing your ear, and fix it with the pads from the box.
- Put the padding back over the speakers and the cable.
- Wear the helmet for a few minutes. If something presses on your ear, move that speaker before you ride.

The microphone
- In a full-face helmet, fix it inside the chin bar, in front of your mouth.
- In an open-face helmet, bring its arm round to the corner of your mouth.
- Keep it close. The further away it is, the more wind the other person hears.

The first pairing
- Plug the speaker cable into the main unit.
- Turn on Bluetooth on your phone, and put the headset in pairing mode as its manual says.
- Choose the headset by its name and make a test call before you leave home.

If the sound is weak
- The speaker is usually too low or too far forward. Move it until it is right over the ear opening.
- Turn the volume up on the phone as well as on the headset.

If the other person hears only wind
- Bring the microphone closer to your mouth.
- Check that the foam cover is on it, and close the visor.

Taking care of it
Take the main unit off the clip when you park and when you charge it. Dry it after rain, and close the cover of the charging port before you ride.`,
      ar: `يستغرق التركيب نحو عشر دقائق ولا يحتاج إلى أدوات. اشحن السماعة بالكامل أولًا، وركّبها على طاولة وليس على الدراجة.

المشبك
- أمسك الخوذة كما ترتديها، وحدد حافتها السفلية من الجهة اليسرى.
- أدخل المشبك الخلفي في الحافة بين الهيكل والبطانة حتى يثبت ولا يتحرك.
- ثبّت الوحدة الرئيسية على المشبك، ثم أدر رأسك كأنك تنظر خلفك. يجب ألا تلامس الوحدة كتفك.

السماعتان
- أبعد بطانة الخد قليلًا، وستجد تجويفًا بجانب كل أذن.
- ضع سماعة في كل تجويف بحيث تواجه أذنك، وثبّتها باللاصقات الموجودة في العلبة.
- أعد البطانة فوق السماعتين والكابل.
- ارتدِ الخوذة لبضع دقائق. وإذا ضغط شيء على أذنك، فحرّك السماعة قبل أن تقود.

الميكروفون
- في الخوذة المغلقة، ثبّته داخل واقي الذقن أمام فمك.
- في الخوذة المفتوحة، اجعل ذراعه تصل إلى جانب فمك.
- اجعله قريبًا. فكلما ابتعد سمع الطرف الآخر صوت الرياح أكثر.

الاقتران الأول
- وصّل كابل السماعتين بالوحدة الرئيسية.
- شغّل البلوتوث في هاتفك، وضع السماعة في وضع الاقتران كما يوضح دليلها.
- اختر السماعة باسمها، وأجرِ مكالمة تجريبية قبل أن تغادر المنزل.

إذا كان الصوت ضعيفًا
- غالبًا ما تكون السماعة منخفضة أو متقدمة أكثر من اللازم. حرّكها حتى تصبح أمام فتحة الأذن تمامًا.
- ارفع الصوت في الهاتف وفي السماعة أيضًا.

إذا كان الطرف الآخر لا يسمع إلا الرياح
- قرّب الميكروفون من فمك.
- تأكد من وجود الغطاء الإسفنجي عليه، وأغلق زجاج الخوذة.

العناية بها
انزع الوحدة الرئيسية عن المشبك عندما تركن الدراجة وعند الشحن. جففها بعد المطر، وأغلق غطاء منفذ الشحن قبل القيادة.`,
    },
  },
  {
    slug: 'water-resistance-ip-ratings',
    updated: '2026-12-27',
    category: 'bluetooth-headsets',
    title: {
      en: 'IPX6, IP56, IP67: what the numbers mean in the rain',
      ar: 'ماذا تعني IPX6 وIP56 وIP67 عند القيادة في المطر',
    },
    description: {
      en: 'What the two digits of an IP rating say about dust and water, and which one a motorcycle headset needs for rain.',
      ar: 'ماذا يقول رقما تصنيف IP عن الغبار والماء، وأي تصنيف تحتاج إليه سماعة الدراجة النارية في المطر.',
    },
    searchAr: {
      description: 'ماذا يقول رقما تصنيف IP عن الغبار والماء، وأي تصنيف تحتاج إليه سماعة الموتوسيكل في المطر.',
    },
    body: {
      en: `An IP rating is two digits after the letters IP. The first is about dust, and the second is about water. They are tested one by one, so read each on its own.

The first digit is dust
- 5: a little dust can get in, but not enough to stop it working.
- 6: no dust gets in.
- X: the maker does not give a dust rating. It does not mean zero.

The second digit is water
- 4: splashes from any side.
- 5: jets of water from any side.
- 6: strong jets of water from any side.
- 7: under water, up to 1 metre deep for 30 minutes.

What you meet on helmet headsets
- IPX6: strong jets of water. Good for riding in the rain.
- IP56: the same for water, and protected from most dust.
- IP67: no dust, and it survives a short fall into water.

A higher number is not always better
A 7 is a test in still water, and a 6 is a test with strong jets. A product with a 7 has not always passed the test for a 6. For a rider, rain at speed is closer to jets, so a 6 matters more than it seems.

What no rating covers
- A charging port that is open. Close its cover before you ride.
- Washing it with a pressure washer or with soap.
- Damage from a fall. A crack lets water in, whatever the rating was.

If a product page gives no rating, take the product off and put it away when it rains.`,
      ar: `تصنيف IP رقمان بعد الحرفين IP. الأول عن الغبار والثاني عن الماء. ويُختبر كل منهما وحده، لذلك اقرأ كل رقم على حدة.

الرقم الأول عن الغبار
- الرقم 5: قد يدخل قليل من الغبار، لكنه لا يكفي لإيقاف عمل المنتج.
- الرقم 6: لا يدخل الغبار إطلاقًا.
- الحرف X: لم تذكر الشركة المصنّعة تصنيفًا للغبار، ولا يعني ذلك صفرًا.

الرقم الثاني عن الماء
- الرقم 4: رذاذ الماء من أي اتجاه.
- الرقم 5: دفعات الماء من أي اتجاه.
- الرقم 6: دفعات الماء القوية من أي اتجاه.
- الرقم 7: تحت الماء حتى عمق متر واحد لمدة 30 دقيقة.

ما تجده في سماعات الخوذة
- تصنيف IPX6: يتحمل دفعات الماء القوية، ويناسب القيادة في المطر.
- تصنيف IP56: مثله في الماء، مع حماية من معظم الغبار.
- تصنيف IP67: لا يدخله الغبار، ويتحمل السقوط في الماء لوقت قصير.

الرقم الأعلى ليس الأفضل دائمًا
اختبار الرقم 7 يتم في ماء ساكن، واختبار الرقم 6 يتم بدفعات قوية. والمنتج الذي يحمل الرقم 7 لم يجتز دائمًا اختبار الرقم 6. والمطر عند السرعة أقرب إلى دفعات الماء، لذلك فالرقم 6 أهم للراكب مما يبدو.

ما لا يشمله أي تصنيف
- منفذ شحن مفتوح. أغلق غطاءه قبل القيادة.
- الغسل بضغط الماء أو بالصابون.
- التلف الناتج عن السقوط. فالشرخ يسمح بدخول الماء مهما كان التصنيف.

إذا لم تذكر صفحة المنتج تصنيفًا، فانزعه وضعه في مكان جاف عند المطر.`,
    },
  },
  {
    slug: 'choose-motorcycle-leg-bag',
    updated: '2026-12-27',
    category: 'bags',
    title: {
      en: 'Leg bags for riders: how to choose and wear one',
      ar: 'حقائب الساق لراكبي الدراجات: كيف تختارها وترتديها',
    },
    description: {
      en: 'What fits in a motorcycle leg bag, hard front or soft, and how to strap it so that it does not swing or touch the bike.',
      ar: 'ما الذي تتسع له حقيبة الساق، وهل تختارها بواجهة صلبة أم لينة، وكيف تثبتها حتى لا تتأرجح أو تلامس الدراجة.',
    },
    searchAr: {
      title: 'حقيبة الساق للموتوسيكل: كيف تختارها وترتديها',
      description: 'ما الذي تتسع له حقيبة الساق، وهل تختارها بواجهة صلبة أم لينة، وكيف تثبتها حتى لا تتأرجح أو تلامس الموتسيكل.',
    },
    body: {
      en: `A leg bag keeps your phone, wallet and papers within reach at a stop, and leaves your back free. It is for small things: for a laptop or shopping you still need a backpack or a box.

What you carry
- Phone, wallet, keys and papers: a slim bag is enough, and you hardly notice it.
- The same with a small bottle of water, gloves or tools: choose a wide bag with several pockets.

Hard front or soft
- A moulded front keeps its shape when it is empty and helps protect a phone from knocks.
- A soft fabric bag gives more room and more pockets, and folds flat when you do not use it.

Zip or buckle
- A zip closes the bag fully, which is better for papers and coins.
- A flap with a quick-release buckle opens with one hand, even with gloves on.

How to wear it
- Fasten the waist belt first. It carries the weight.
- Let the bag rest on the outside of your thigh, then close the leg strap.
- Tighten the leg strap until the bag stops swinging, but not so much that it presses when you bend your knee.
- Tuck in the loose ends of the straps.

Before you ride
Sit on the bike and turn the bars fully to each side. The bag must not touch the tank, the exhaust or any moving part. If it does, move it to the other leg.

Rain
Unless its page says that a bag is waterproof, treat it as if it is not. Put your phone and papers in a small plastic bag inside it.`,
      ar: `تجعل حقيبة الساق هاتفك ومحفظتك وأوراقك في متناول يدك عند التوقف، وتترك ظهرك حرًّا. وهي للأغراض الصغيرة: أما الحاسوب أو المشتريات فتحتاج إلى حقيبة ظهر أو صندوق.

ماذا تحمل معك
- الهاتف والمحفظة والمفاتيح والأوراق: تكفي حقيبة نحيفة لا تكاد تشعر بها.
- الأغراض نفسها مع زجاجة ماء صغيرة أو قفازات أو أدوات: اختر حقيبة واسعة بعدة جيوب.

واجهة صلبة أم لينة
- تحتفظ الواجهة المقولبة بشكلها وهي فارغة، وتساعد على حماية الهاتف من الصدمات.
- توفر الحقيبة القماشية مساحة وجيوبًا أكثر، وتُطوى عندما لا تستخدمها.

سحّاب أم إبزيم
- يغلق السحّاب الحقيبة بالكامل، وهو أفضل للأوراق والعملات.
- يُفتح الغطاء ذو الإبزيم السريع بيد واحدة، حتى مع القفازات.

كيف ترتديها
- أغلق حزام الخصر أولًا، فهو الذي يحمل الوزن.
- دع الحقيبة تستقر على الجانب الخارجي من الفخذ، ثم أغلق شريط الساق.
- شدّ شريط الساق حتى تتوقف الحقيبة عن التأرجح، دون أن يضغط عليك عند ثني الركبة.
- أدخل أطراف الأشرطة الزائدة حتى لا تتدلى.

قبل أن تنطلق
اجلس على الدراجة وأدر المقود إلى أقصى كل جانب. يجب ألا تلامس الحقيبة الخزان أو العادم أو أي جزء متحرك. وإذا لامست شيئًا منها، فانقلها إلى الساق الأخرى.

المطر
ما لم تذكر صفحة الحقيبة أنها مقاومة للماء، فتعامل معها على أنها ليست كذلك. ضع هاتفك وأوراقك في كيس بلاستيكي صغير داخلها.`,
    },
  },
];
