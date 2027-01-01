// Reviewed January 1, 2027. Keep pointers, recruitment status and email
// addresses live. A changed registry date automatically retires the note.
const highlights = {
  "news-261209060232.htm": {
    "title": "A pill tested in the first 24 hours",
    "summary": "In China, researchers gave oral edaravone or a placebo to 614 people soon after a specific kind of blocked-artery stroke. More people on the drug had little or no disability at 90 days. The big catch is timing. This trial doesn’t tell us whether starting it weeks or months later helps.",
    "simpleTitle": "A pill on the first day",
    "simpleSummary": "In China, 614 people had one kind of stroke from a blocked artery. Within 24 hours, they got edaravone or a lookalike pill with no drug in it. At 90 days, more people on edaravone had little or no disability. Would starting weeks or months later help? We don’t know.",
    "date": "2026-12-11"
  },
  "news-intensive-blood-pressure-control-in-stroke-survivors-lowered-risk-of-cardiovascular-events": {
    "title": "What should my blood pressure be?",
    "summary": "A study in Brazil followed more than 4,000 people after a stroke or mini-stroke. The group treated to a lower pressure target had fewer major heart and circulation problems. These were conference results. Ask your clinician what range makes sense for you and what to do if you feel dizzy.",
    "simpleTitle": "Which blood pressure numbers should I aim for?",
    "simpleSummary": "In Brazil, doctors followed more than 4,000 people after a stroke or mini-stroke. People whose doctors aimed for lower numbers had fewer serious heart and blood vessel problems. These are early results from a meeting. Ask your doctor, “What numbers are right for me? What if I get dizzy?”",
    "date": "2026-11-07"
  },
  "news-can-a-low-cost-diuretic-medication-help-to-lower-blood-pressure-after-a-stroke": {
    "title": "An inexpensive blood pressure drug got a closer look",
    "summary": "In an early report, people whose pressure was still high after a stroke had lower readings with an added water pill called spironolactone. That’s a result about blood pressure. It doesn’t tell us how much movement came back. Ask your clinician before changing any medicine.",
    "simpleTitle": "What if your blood pressure stays high?",
    "simpleSummary": "Some people still had high blood pressure after a stroke. An inexpensive water pill called spironolactone brought their numbers down further. These early results don’t tell us if people could move better. Ask your doctor before changing any medicine.",
    "date": "2026-11-07"
  },
  "news-260924020407.htm": {
    "title": "Sleep and the brain’s cleanup crew",
    "summary": "In mice, strengthening daily rhythms helped the brain clear waste after a stroke. A clever experiment, and still a mouse study. If poor sleep is getting in the way of your day, that’s worth bringing up with your doctor now.",
    "simpleTitle": "How a mouse’s brain clears out waste",
    "simpleSummary": "Scientists helped mice get back into a steady day and night rhythm after a stroke. Their brains cleared out more waste. We don’t know if this works in people. If poor sleep makes your day harder, tell your doctor.",
    "date": "2026-09-28"
  },
  "news-260921081116.htm": {
    "title": "Stem cells and movement in mice",
    "summary": "Researchers saw better movement in mice after a stem cell transplant. There’s a long way from a mouse in a lab to a treatment people can count on. That headline is a good reason to follow the research and a lousy reason to get out your wallet.",
    "simpleTitle": "Mice walked better after getting stem cells",
    "simpleSummary": "Scientists put stem cells into the brains of mice after a stroke. The mice moved better. We don’t know if this would help people. It’s worth following the research. This study alone is no reason to pay for treatment.",
    "date": "2026-09-22"
  },
  "NCT07982507": {
    "title": "A powered ankle brace for turns",
    "summary": "The team compares walking in figure eights with and without ankle help. You must be able to walk for five minutes on the ground and on a treadmill without a therapist or leg brace. The study allows one cane. Ask how many trips to Chapel Hill it takes.",
    "simpleTitle": "Can an ankle brace help you turn?",
    "simpleSummary": "You walk in figure eights with and without help from a powered brace. Can you walk for five minutes on the ground and on a treadmill? One cane is OK. You need to manage without a leg brace or a therapist’s help. Ask how many trips you’d make to Chapel Hill.",
    "date": "2026-12-09"
  },
  "NCT06682429": {
    "title": "Arm exercises and games at home",
    "summary": "Ages 18–85 with arm weakness 90–270 days after stroke. A draw decides who gets home therapy now and who gets the offer later. Four visits include one MRI. Ask if the team can waive its 90-minute drive limit.",
    "simpleTitle": "Games that get your arm moving",
    "simpleSummary": "Is your arm still weak 90–270 days after a stroke? This study is for ages 18–85. A draw decides who gets home therapy now and who gets the offer later. You’d make four visits and have one MRI scan. More than a 90-minute drive away? Ask if they can make an exception.",
    "date": "2026-12-09"
  },
  "NCT06322030": {
    "title": "Exercise and weight loss for veterans",
    "summary": "Veterans ages 40–80 with leg weakness, BMI over 30 and a stroke at least six months ago. You must be able to walk 150 feet. Groups try exercise, weight loss, both or a waitlist over 15 weeks. Ask about trips to Charleston.",
    "simpleTitle": "How do exercise and weight loss compare?",
    "simpleSummary": "This is for veterans ages 40–80 with a weak leg and a BMI over 30. Your stroke must have been at least six months ago. You need to be able to walk 150 feet. Over 15 weeks, some people exercise, some work on losing weight and some do both. Others wait. Ask about trips to Charleston.",
    "date": "2026-11-24"
  },
  "NCT05447884": {
    "title": "A wearable robot for the hips",
    "summary": "Ages 18–64 with weakness on one side after a stroke in the past six months. You must be able to walk 1,000 feet unaided. The team compares walking with and without a powered hip device. Ask about up to five lab visits in eight weeks.",
    "simpleTitle": "Walk with a robot on your hips",
    "simpleSummary": "Are you 18–64 and weak on one side after a stroke in the last six months? You need to walk 1,000 feet on your own. You’d walk with and without help from the robot. Ask about up to five trips to the lab in eight weeks.",
    "date": "2026-11-13"
  },
  "NCT05894434": {
    "title": "Light and sound for lost side vision",
    "summary": "The team tests flashes and sounds for people who lost the same half of their view in both eyes. Vision loss must be under a month old or at least six months old. A neurologist must refer you. Ask about rides and MRI screening.",
    "simpleTitle": "Is half the view missing in both eyes?",
    "simpleSummary": "You’d try flashes of light and sounds. The same half must be missing in both eyes. It must have started less than a month ago or at least six months ago. A neurologist needs to refer you. Ask about rides and whether you can have an MRI scan.",
    "date": "2026-10-30"
  },
  "NCT04908423": {
    "title": "Can an arm shot change walking?",
    "summary": "Ages 18–79 with tight arm and leg muscles after stroke. You must be able to walk 10 meters unaided. The team tests walking before a Xeomin injection in the arm and again 4–6 weeks later. Ask about return trips to Charlotte.",
    "simpleTitle": "A shot in the arm to help you walk?",
    "simpleSummary": "This study is for ages 18–79 with tight arm and leg muscles after a stroke. You need to walk 10 meters without help. The team checks your walk before a shot of Xeomin in your arm. They check again 4–6 weeks later. Ask about trips back to Charlotte.",
    "date": "2026-10-26"
  },
  "NCT05628324": {
    "title": "Play a game with arm muscles",
    "summary": "For moderate trouble using one arm more than six months after stroke. Everyone practices tasks. One group also controls a game with muscle signals. They exclude other arm rehab at the same time. Don’t stop therapy to join. Ask about rides for 23 lab visits in Charleston.",
    "simpleTitle": "Play a game with signals from your arm",
    "simpleSummary": "Do you still have moderate trouble using one arm more than six months after a stroke? Everyone practices tasks. One group also controls a game with signals from their arm muscles. The study rules out other arm therapy at the same time. Don’t stop therapy to join. Ask about rides to Charleston for 23 lab visits.",
    "date": "2026-10-07"
  },
  "NCT07792655": {
    "title": "Hand practice at home by video",
    "summary": "Ages 40–75, at least six months after stroke. The team compares 18 sessions of hand practice by video with a written home plan over six weeks. The study excludes strokes in the cerebellum. Ask if testing requires a trip to Ann Arbor.",
    "simpleTitle": "Hand practice by video or on paper",
    "simpleSummary": "This study is for ages 40–75 at least six months after a stroke. A stroke in the cerebellum rules this study out. One group gets help by video at home. The other has a written plan. Both do 18 sessions in six weeks. Ask if you’d go to Ann Arbor for tests.",
    "date": "2026-10-15"
  },
  "NCT06569121": {
    "title": "A group for food and fitness",
    "summary": "Ages 18–85, at least a year after your first stroke, with BMI of 25 or higher. There are 22 remote sessions over a year on eating well and staying active. Some people wait six months to start. Ask if you can do every visit from NC.",
    "simpleTitle": "Meet online to talk about food and exercise",
    "simpleSummary": "This group is for ages 18–85 with a BMI of 25 or more. Your first stroke must have been at least a year ago. The group meets online 22 times in a year. Some people wait six months to start. Ask if you can do it all from North Carolina.",
    "date": "2026-10-13"
  },
  "NCT07635329": {
    "title": "Vision practice on a home computer",
    "summary": "For adults missing part of their view at least three months after stroke. Participants try two kinds of visual tasks at home for three weeks each. You must be able to have an MRI. Ask how often you’d need to travel to Washington, DC.",
    "simpleTitle": "Can computer exercises help you see?",
    "simpleSummary": "This is for adults who lost part of their sight after a stroke. The stroke must have been at least three months ago. You try two kinds of tasks for three weeks each. You need to be able to have an MRI scan. Ask how often you’d go to Washington, DC.",
    "date": "2026-09-14"
  },
  "pmid-43222241": {
    "title": "Which tech helps you use an arm?",
    "summary": "In a review of 91 trials, robots, virtual reality and devices that read brain signals all showed promise on an arm movement test. The results for everyday tasks were less clear for virtual reality. The evidence was weak, and no device was a clear winner.",
    "simpleTitle": "Can a robot help you use your arm?",
    "simpleSummary": "A look at 91 studies found three things that might help on arm tests. They were robots, virtual reality and tools that read brain signals. Would virtual reality help you get dressed, too? That’s less clear. The evidence is weak. No one tool stood out.",
    "date": "2026-12-21"
  },
  "pmid-43255537": {
    "title": "How the brain changes during rehab",
    "summary": "Researchers scanned 35 people twice, three months apart. Changes in how parts of the brain worked together helped explain differences in movement at the second visit. This small study can’t predict how far any one person will get.",
    "simpleTitle": "Why does moving get easier for some people?",
    "simpleSummary": "Researchers gave 35 people two brain scans three months apart. Parts of the brain changed how they worked together. Those changes helped explain why some people moved better at the second visit. This small study can’t tell you how far you’ll get.",
    "date": "2026-12-15"
  },
  "pmid-43236593": {
    "title": "Magnetic pulses on one side or both?",
    "summary": "Seven trials tested magnetic pulses to the brain for arm recovery. Treating both sides showed some benefit compared with a pretend treatment. Results varied widely, and treating both sides had no clear edge over treating one.",
    "simpleTitle": "Can magnets help you move your arm?",
    "simpleSummary": "Seven studies tested magnetic pulses on the brain. Treating both sides helped more on arm tests than a pretend treatment did. Results varied a lot. Was treating both sides better than treating one? It’s hard to tell.",
    "date": "2026-12-09"
  },
  "pmid-43169945": {
    "title": "Can a hard workout help you think?",
    "summary": "Some people scored better on thinking tests after intense exercise. Only 15 of the 40 studies involved stroke survivors, and the review didn’t check how long improvements lasted. A good question for your physical therapist is “What level of effort is safe for me?”",
    "simpleTitle": "Is it easier to think after a tough workout?",
    "simpleSummary": "Some people did better on thinking tests after hard exercise. Only 15 of the 40 studies included people who’d had a stroke. The review didn’t check how long the change lasted. Ask your physical therapist, “How hard can I safely push myself?”",
    "date": "2026-12-07"
  },
  "pmid-42034570": {
    "title": "What a scan can tell us about words",
    "summary": "In 21 studies, damage to one pathway on the left side of the brain was a useful clue to how much trouble people had with language after stroke. Researchers used different scans and tests. They still can’t tell from a scan exactly how someone’s speech will change.",
    "simpleTitle": "Can a brain scan tell me how I’ll speak?",
    "simpleSummary": "In 21 studies, one link on the left side of the brain stood out. Damage there gave a clue to how hard it was to use words. The scans and tests weren’t all the same. A scan still can’t tell you exactly how your speech will change.",
    "date": "2026-12-04"
  },
  "pmid-43252608": {
    "title": "Can a small current help with balance?",
    "summary": "In a study of 50 people, everyone had rehab. One group also got electrical stimulation through the scalp. After two weeks, that group did better on leg movement and balance tests than the group that got pretend stimulation. We don’t know if the gains lasted.",
    "simpleTitle": "What helped people stay steady on their feet?",
    "simpleSummary": "All 50 people had rehab. One group also got a weak electric current through the skin on their head. The other had a pretend treatment. After two weeks, the first group did better on tests of balance and leg movement. We don’t know if that lasted.",
    "date": "2026-12-01"
  },
  "pmid-43221747": {
    "title": "Was it the robot or the extra practice?",
    "summary": "People who got extra hand therapy with a robot made bigger gains in arm and hand movement. They were still ahead six months after the study began. They also got 30 more minutes of therapy each session, so it’s hard to tell how much credit the robot deserves.",
    "simpleTitle": "The robot group got 30 extra minutes",
    "simpleSummary": "People who practiced with a robot got more movement back in their arms and hands. They were still ahead six months after the study started. But they also practiced 30 minutes longer each time. How much did the robot itself help? We can’t tell.",
    "date": "2026-12-01"
  },
  "pmid-43114984": {
    "title": "A mirror and a little practice",
    "summary": "Both groups got the same amount of therapy. The group that spent half the time practicing tasks with a mirror did better on arm tests after 12 weeks. The study only included 40 people ages 45 to 60. What would mirror practice look like for a task you miss?",
    "simpleTitle": "What would you like to try with a mirror?",
    "simpleSummary": "Both groups spent the same time in therapy. One used a mirror for half that time to practice everyday tasks. That group did better on arm tests after 12 weeks. Only 40 people took part. All were 45 to 60. What do you miss doing?",
    "date": "2026-12-01"
  },
  "pmid-43168965": {
    "title": "Did everyday life feel any better?",
    "summary": "Across 38 trials after stroke or a mini-stroke, people in exercise programs reported a small improvement in quality of life compared with the other groups. A useful question for your therapist is “Can we pick something I’d enjoy enough to keep doing?”",
    "simpleTitle": "Does exercise make the day feel better?",
    "simpleSummary": "In 38 studies, people rated their quality of life after a stroke or mini-stroke. Those in exercise groups reported a little more improvement than the others. Ask your therapist, “Can we find something I like enough to keep doing?”",
    "date": "2026-11-26"
  },
  "pmid-43162939": {
    "title": "Can robots or virtual reality help with walking?",
    "summary": "A review of 66 trials found signs that some kinds of virtual reality and robot training helped people move their legs, balance and get around. The researchers had very little confidence in the comparisons. What could you try with equipment your clinic already has?",
    "simpleTitle": "Could a robot help me get around?",
    "simpleSummary": "Researchers looked at 66 studies. Some kinds of practice with robots or virtual reality may help. People might move their legs, balance or walk better. It’s hard to say which works best. Ask your therapist, “What could we try with what’s already here?”",
    "date": "2026-11-25"
  }
};

export function explain(row) {
  const entry = highlights[row.id];
  if (Object.hasOwn(highlights, row.id) && entry.date === row.date)
    return {...row, ...entry};
  if (row.id.startsWith("news-") && /\b(mice|rats|mouse model|animal model)\b/i.test(row.title+" "+row.summary))
    return {...row,
      title:"Animal research · "+row.title,
      summary:"This work is still in animals. We don’t yet know whether it will help people.\n\n"+row.summary,
      simpleTitle:"Tested in animals · "+row.title,
      simpleSummary:"So far, the team has only tried this in animals. We don’t know if it helps people.\n\n"+row.summary};
  return row;
}
