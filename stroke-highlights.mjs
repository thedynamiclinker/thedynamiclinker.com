// Reviewed January 1, 2027. Keep pointers, recruitment status and email
// addresses live. A changed registry date automatically retires the note.
const highlights = {
  "news-261209060232.htm": {
    "title": "A pill tested in the first 24 hours",
    "summary": "In China, researchers gave oral edaravone or a placebo to 614 people soon after a specific kind of blocked-artery stroke. More people on the drug had little or no disability at 90 days. The big catch is timing. This trial doesn’t tell us whether starting it weeks or months later helps.",
    "date": "2026-12-11"
  },
  "news-intensive-blood-pressure-control-in-stroke-survivors-lowered-risk-of-cardiovascular-events": {
    "title": "What should my blood pressure be?",
    "summary": "A study in Brazil followed more than 4,000 people after a stroke or mini-stroke. The group treated to a lower pressure target had fewer major heart and circulation problems. These were conference results. Ask your clinician what range makes sense for you and what to do if you feel dizzy.",
    "date": "2026-11-07"
  },
  "news-can-a-low-cost-diuretic-medication-help-to-lower-blood-pressure-after-a-stroke": {
    "title": "An inexpensive blood pressure drug got a closer look",
    "summary": "In an early report, people whose pressure was still high after a stroke had lower readings with an added water pill called spironolactone. That’s a result about blood pressure. It doesn’t tell us how much movement came back. Ask your clinician before changing any medicine.",
    "date": "2026-11-07"
  },
  "news-260924020407.htm": {
    "title": "Sleep and the brain’s cleanup crew",
    "summary": "In mice, strengthening daily rhythms helped the brain clear waste after a stroke. A clever experiment, and still a mouse study. If poor sleep is getting in the way of your day, that’s worth bringing up with your doctor now.",
    "date": "2026-09-28"
  },
  "news-260921081116.htm": {
    "title": "Stem cells and movement in mice",
    "summary": "Researchers saw better movement in mice after a stem cell transplant. There’s a long way from a mouse in a lab to a treatment people can count on. That headline is a good reason to follow the research and a lousy reason to get out your wallet.",
    "date": "2026-09-22"
  },
  "NCT07982507": {
    "title": "A powered ankle brace for turns",
    "summary": "The team compares walking in figure eights with and without ankle help. You must be able to walk for five minutes on the ground and on a treadmill without a therapist or leg brace. The study allows one cane. Ask how many trips to Chapel Hill it takes.",
    "date": "2026-12-09"
  },
  "NCT06682429": {
    "title": "Arm exercises and games at home",
    "summary": "Ages 18–85 with arm weakness 90–270 days after stroke. A draw decides who gets home therapy now and who gets the offer later. Four visits include one MRI. Ask if the team can waive its 90-minute drive limit.",
    "date": "2026-12-09"
  },
  "NCT06322030": {
    "title": "Exercise and weight loss for veterans",
    "summary": "Veterans ages 40–80 with leg weakness, BMI over 30 and a stroke at least six months ago. You must be able to walk 150 feet. Groups try exercise, weight loss, both or a waitlist over 15 weeks. Ask about trips to Charleston.",
    "date": "2026-11-24"
  },
  "NCT05447884": {
    "title": "A wearable robot for the hips",
    "summary": "Ages 18–64 with weakness on one side after a stroke in the past six months. You must be able to walk 1,000 feet unaided. The team compares walking with and without a powered hip device. Ask about up to five lab visits in eight weeks.",
    "date": "2026-11-13"
  },
  "NCT05894434": {
    "title": "Light and sound for lost side vision",
    "summary": "The team tests flashes and sounds for people who lost the same half of their view in both eyes. Vision loss must be under a month old or at least six months old. A neurologist must refer you. Ask about rides and MRI screening.",
    "date": "2026-10-30"
  },
  "NCT04908423": {
    "title": "Can an arm shot change walking?",
    "summary": "Ages 18–79 with tight arm and leg muscles after stroke. You must be able to walk 10 meters unaided. The team tests walking before a Xeomin injection in the arm and again 4–6 weeks later. Ask about return trips to Charlotte.",
    "date": "2026-10-26"
  },
  "NCT05628324": {
    "title": "Play a game with arm muscles",
    "summary": "For moderate trouble using one arm more than six months after stroke. Everyone practices tasks. One group also controls a game with muscle signals. They exclude other arm rehab at the same time. Don’t stop therapy to join. Ask about rides for 23 lab visits in Charleston.",
    "date": "2026-10-07"
  },
  "NCT07792655": {
    "title": "Hand practice at home by video",
    "summary": "Ages 40–75, at least six months after stroke. The team compares 18 sessions of hand practice by video with a written home plan over six weeks. The study excludes strokes in the cerebellum. Ask if testing requires a trip to Ann Arbor.",
    "date": "2026-10-15"
  },
  "NCT06569121": {
    "title": "A group for food and fitness",
    "summary": "Ages 18–85, at least a year after your first stroke, with BMI of 25 or higher. There are 22 remote sessions over a year on eating well and staying active. Some people wait six months to start. Ask if you can do every visit from NC.",
    "date": "2026-10-13"
  },
  "NCT07635329": {
    "title": "Vision practice on a home computer",
    "summary": "For adults missing part of their view at least three months after stroke. Participants try two kinds of visual tasks at home for three weeks each. You must be able to have an MRI. Ask how often you’d need to travel to Washington, DC.",
    "date": "2026-09-14"
  },
  "pmid-43222241": {
    "title": "Which tech helps you use an arm?",
    "summary": "In a review of 91 trials, robots, virtual reality and devices that read brain signals all showed promise on an arm movement test. The results for everyday tasks were less clear for virtual reality. The evidence was weak, and no device was a clear winner.",
    "date": "2026-12-21"
  },
  "pmid-43255537": {
    "title": "How the brain changes during rehab",
    "summary": "Researchers scanned 35 people twice, three months apart. Changes in how parts of the brain worked together helped explain differences in movement at the second visit. This small study can’t predict how far any one person will get.",
    "date": "2026-12-15"
  },
  "pmid-43236593": {
    "title": "Magnetic pulses on one side or both?",
    "summary": "Seven trials tested magnetic pulses to the brain for arm recovery. Treating both sides showed some benefit compared with a pretend treatment. Results varied widely, and treating both sides had no clear edge over treating one.",
    "date": "2026-12-09"
  },
  "pmid-43169945": {
    "title": "Can a hard workout help you think?",
    "summary": "Some people scored better on thinking tests after intense exercise. Only 15 of the 40 studies involved stroke survivors, and the review didn’t check how long improvements lasted. A good question for your physical therapist is “What level of effort is safe for me?”",
    "date": "2026-12-07"
  },
  "pmid-42034570": {
    "title": "What a scan can tell us about words",
    "summary": "In 21 studies, damage to one pathway on the left side of the brain was a useful clue to how much trouble people had with language after stroke. Researchers used different scans and tests. They still can’t tell from a scan exactly how someone’s speech will change.",
    "date": "2026-12-04"
  },
  "pmid-43252608": {
    "title": "Can a small current help with balance?",
    "summary": "In a study of 50 people, everyone had rehab. One group also got electrical stimulation through the scalp. After two weeks, that group did better on leg movement and balance tests than the group that got pretend stimulation. We don’t know if the gains lasted.",
    "date": "2026-12-01"
  },
  "pmid-43221747": {
    "title": "Was it the robot or the extra practice?",
    "summary": "People who got extra hand therapy with a robot made bigger gains in arm and hand movement. They were still ahead six months after the study began. They also got 30 more minutes of therapy each session, so it’s hard to tell how much credit the robot deserves.",
    "date": "2026-12-01"
  },
  "pmid-43114984": {
    "title": "A mirror and a little practice",
    "summary": "Both groups got the same amount of therapy. The group that spent half the time practicing tasks with a mirror did better on arm tests after 12 weeks. The study only included 40 people ages 45 to 60. What would mirror practice look like for a task you miss?",
    "date": "2026-12-01"
  },
  "pmid-43168965": {
    "title": "Did everyday life feel any better?",
    "summary": "Across 38 trials after stroke or a mini-stroke, people in exercise programs reported a small improvement in quality of life compared with the other groups. A useful question for your therapist is “Can we pick something I’d enjoy enough to keep doing?”",
    "date": "2026-11-26"
  },
  "pmid-43162939": {
    "title": "Can robots or virtual reality help with walking?",
    "summary": "A review of 66 trials found signs that some kinds of virtual reality and robot training helped people move their legs, balance and get around. The researchers had very little confidence in the comparisons. What could you try with equipment your clinic already has?",
    "date": "2026-11-25"
  }
};

export function explain(row) {
  const entry = highlights[row.id];
  if (entry && entry.date === row.date)
    return {...row, title:entry.title, summary:entry.summary};
  if (row.id.startsWith("news-") && /\b(mice|rats|mouse model|animal model)\b/i.test(row.title+" "+row.summary))
    return {...row, title:"Animal research · "+row.title, summary:"This work is still in animals. We don’t yet know whether it will help people.\n\n"+row.summary};
  return row;
}
