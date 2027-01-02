// Scope every cache entry to this copy of the installed homestead.
const scope = self.registration.scope;
const prefix = 'ancestral-home:' + new URL(scope).pathname + ':';
const cacheName = prefix + '70055c4f5c370baa6918';
// The static host redirects index.html to its directory. Precache the final
// navigation URL so the offline browser receives a non-redirected response.
const files = new Set(["abc-celebrate.js", "abc-directions.js", "abc-english.js", "abc-everly.js", "abc-family-voice.js", "abc-listen-en.js", "abc-listen-zh.js", "abc-mandarin.js", "abc-parents.js", "abc-pig-3.js", "abc-pig-4.js", "abc-pup-voice.js", "ancestral-checkpoint.json", "app.js", "apple-touch-icon.png", "art/abc-angry.webp", "art/abc-friends.webp", "art/abc-hop.webp", "art/abc-icons.webp", "art/abc-meadow.webp", "art/abc-pig.webp", "art/abc-sudoku.webp", "art/abc-wave.webp", "art/abc-words.webp", "art/abc-yard.webp", "art/admin-rabbit.png", "art/agent.png", "art/avatar0.png", "art/avatar1.png", "art/avatar10.png", "art/avatar11.png", "art/avatar12.png", "art/avatar13.png", "art/avatar14.png", "art/avatar15.png", "art/avatar2.png", "art/avatar3.png", "art/avatar4.png", "art/avatar5.png", "art/avatar6.png", "art/avatar7.png", "art/avatar8.png", "art/avatar9.png", "art/book.png", "art/coin.png", "art/creator-100-years-1.webp", "art/creator-100-years-2.webp", "art/creator-bound-2-1.webp", "art/creator-chandelier-1.webp", "art/creator-chandelier-2.webp", "art/creator-chandelier-3.webp", "art/creator-church-1.webp", "art/creator-church-2.webp", "art/creator-church-3.webp", "art/creator-elastic-heart-1.webp", "art/creator-elastic-heart-2.webp", "art/creator-gods-perspective-1.webp", "art/creator-milk-honey-1.webp", "art/creator-milk-honey-2.webp", "art/creator-milk-honey-3.webp", "art/creator-milk-honey-4.webp", "art/creator-milkshake-1.webp", "art/creator-milkshake-2.webp", "art/creator-my-eyes-1.webp", "art/creator-my-eyes-2.webp", "art/dog-album.webp", "art/dog-archie.webp", "art/dog-briarwood-farm.webp", "art/dog-bucky.webp", "art/dog-buddy.webp", "art/dog-call.webp", "art/dog-caroline.webp", "art/dog-charles-diary.webp", "art/dog-charles.webp", "art/dog-dog-at-door.webp", "art/dog-fluff-dry.webp", "art/dog-garden.webp", "art/dog-greatest.webp", "art/dog-in-a-fix.webp", "art/dog-jack.webp", "art/dog-mickey-diary.webp", "art/dog-mickey.webp", "art/dog-millenials.webp", "art/dog-oscar-in-the-woods.webp", "art/dog-petie.webp", "art/dog-piper.webp", "art/dog-postwar.webp", "art/dog-rescue.webp", "art/dog-roxy-concert.webp", "art/dog-safe-deposit.webp", "art/dog-sea.webp", "art/dog-silent.webp", "art/dog-simba-state-portrait.webp", "art/dog-small-change.webp", "art/dog-supper-time.webp", "art/dog-the-long-way.webp", "art/dog-turducken-christmas.webp", "art/dog-whiskers.webp", "art/dog-yogi.webp", "art/dynasty-0.webp", "art/dynasty-1.webp", "art/dynasty-2.webp", "art/dynasty-3.webp", "art/dynasty-4.webp", "art/dynasty-5.webp", "art/dynasty-6.webp", "art/dynasty-7.webp", "art/dynasty-8.webp", "art/eric-blue.png", "art/eric-paris.png", "art/eric-trip-0.png", "art/eric-trip-1.png", "art/eric-trip-2.png", "art/eric-trip-3.png", "art/gear.png", "art/github.png", "art/githublabel.png", "art/green-grain.png", "art/heart-empty.png", "art/heart-full.png", "art/heart-harvest.png", "art/heart-shared.png", "art/home.png", "art/homestead.png", "art/howse.png", "art/icon0.png", "art/icon1.png", "art/icon10.png", "art/icon11.png", "art/icon2.png", "art/icon3.png", "art/icon4.png", "art/icon5.png", "art/icon6.png", "art/icon7.png", "art/icon8.png", "art/icon9.png", "art/kin.png", "art/lock.png", "art/london-visitors.png", "art/manila-folder-304554.webp", "art/manila-folder-304556.webp", "art/manila-folder-304557.webp", "art/manila-folder-304558.webp", "art/manila-folder-304559.webp", "art/manila-folder-304560.webp", "art/manila-folder-304561.webp", "art/manila-folder-304562.webp", "art/megastore.png", "art/message.png", "art/paper-grain.png", "art/pet-angora.png", "art/pet-black.png", "art/pet-dutch.png", "art/pet-golden-retriever.png", "art/pet-holland-lop.png", "art/pet-jack-russell.png", "art/pet-orange-tabby.png", "art/pet-pomeranian.png", "art/pet-walk.png", "art/pet-white.png", "art/project-abc-house.png", "art/project-bts-house.png", "art/project-bts-ideas.png", "art/project-optimal.png", "art/project-tabulate.png", "art/project-wobot.png", "art/pup-baby.webp", "art/pup-blue-pup.webp", "art/pup-blue.webp", "art/pup-collie.webp", "art/pup-cow.webp", "art/pup-dachshund.webp", "art/pup-dalmatian.webp", "art/pup-duck.webp", "art/pup-floppy.webp", "art/pup-kelpie.webp", "art/pup-labrador.webp", "art/pup-lamb.webp", "art/pup-pig.webp", "art/pup-pointy.webp", "art/pup-pomeranian.webp", "art/pup-poodle.webp", "art/pup-red-pup.webp", "art/pup-red.webp", "art/pup-sheep.webp", "art/pup-terrier.webp", "art/puppy-love-304546.webp", "art/puppy-love-304547.webp", "art/puppy-love-304548.webp", "art/puppy-love-304550.webp", "art/puppy-love-304551.webp", "art/puppy-love-304552.webp", "art/puppy-love-304553.webp", "art/regent-face.webp", "art/scarborough/original-304563.webp", "art/scarborough/original-304564.webp", "art/scarborough/original-304565.webp", "art/scarborough/original-304566.webp", "art/scarborough/original-304567.webp", "art/scarborough/original-304568.webp", "art/scarborough/original-304569.webp", "art/scarborough/original-304570.webp", "art/scarborough/original-304571.webp", "art/scarborough/original-304572.webp", "art/scarborough/original-304573.webp", "art/scarborough/original-304574.webp", "art/scarborough/original-304575.webp", "art/scarborough/original-304576.webp", "art/scarborough/original-304577.webp", "art/scarborough/original-304578.webp", "art/scarborough/original-304579.webp", "art/scarborough/original-304580.webp", "art/scarborough/original-304581.webp", "art/scarborough/original-304582.webp", "art/scarborough/original-304583.webp", "art/scarborough/original-304584.webp", "art/scarborough/original-304585.webp", "art/scarborough/original-304586.webp", "art/scarborough/original-304587.webp", "art/scarborough/original-304588.webp", "art/scarborough/original-304589.webp", "art/scarborough/original-304590.webp", "art/scarborough/original-304591.webp", "art/scarborough/original-304592.webp", "art/scarborough/original-304593.webp", "art/scarborough/original-304594.webp", "art/scarborough/original-304595.webp", "art/scarborough/original-304596.webp", "art/scarborough/original-304597.webp", "art/scarborough/original-304598.webp", "art/scarborough/original-304599.webp", "art/scarborough/original-304600.webp", "art/scarborough/original-304601.webp", "art/scarborough/original-304602.webp", "art/scarborough/original-304603.webp", "art/scarborough/original-304604.webp", "art/scarborough/original-304605.webp", "art/scarborough/original-304606.webp", "art/scarborough/original-304607.webp", "art/scarborough/original-304608.webp", "art/scarborough/original-304609.webp", "art/scarborough/original-304610.webp", "art/scarborough/original-304630.webp", "art/scarborough/original-304631.webp", "art/scarborough/original-304632.webp", "art/scarborough/original-304633.webp", "art/scarborough/original-304634.webp", "art/scarborough/original-304635.webp", "art/scarborough/original-304636.webp", "art/scarborough/original-304637.webp", "art/scarborough/original-304638.webp", "art/scarborough/original-304639.webp", "art/scarborough/original-304640.webp", "art/scarborough/original-304641.webp", "art/scarborough/original-304642.webp", "art/scarborough/original-304643.webp", "art/scarborough/original-304644.webp", "art/scarborough/original-304645.webp", "art/scarborough/original-304646.webp", "art/scarborough/original-304647.webp", "art/scarborough/original-304648.webp", "art/scarborough/original-304649.webp", "art/scarborough/original-304650.webp", "art/scarborough/original-304651.webp", "art/scarborough/original-304653.webp", "art/scarborough/original-304654.webp", "art/scarborough/original-304655.webp", "art/scarborough/original-304656.webp", "art/scarborough/original-304657.webp", "art/scarborough/original-304658.webp", "art/scarborough/original-304659.webp", "art/scarborough/original-304660.webp", "art/scarborough/original-304661.webp", "art/scarborough/original-304662.webp", "art/scarborough/original-304663.webp", "art/scarborough/original-304664.webp", "art/scarborough/original-304665.webp", "art/scarborough/original-304666.webp", "art/scarborough/original-304667.webp", "art/scarborough/original-304668.webp", "art/scarborough/original-304669.webp", "art/scarborough/original-304670.webp", "art/scarborough/original-304671.webp", "art/scarborough/original-304672.webp", "art/scarborough/original-304673.webp", "art/scarborough/original-304674.webp", "art/scarborough/original-304675.webp", "art/scarborough/original-304676.webp", "art/scarborough/original-304677.webp", "art/scarborough/original-304678.webp", "art/scarborough/original-304679.webp", "art/scarborough/original-304680.webp", "art/scarborough/original-304699.webp", "art/scarborough/original-carpet.webp", "art/scarborough/original-coffee.webp", "art/scarborough/original-downstairs.webp", "art/scarborough/original-inside.webp", "art/scarborough/original-moon.webp", "art/scarborough/original-sheet.webp", "art/scarborough/original-tablet.webp", "art/scarborough/original-tent.webp", "art/scarborough/original-tv.webp", "art/seed.png", "art/side-b-caller.webp", "art/side-b-gurion.webp", "art/side-b-heavens.webp", "art/side-b-regent.webp", "art/six-cutouts.webp", "art/six-parka.webp", "art/six-snapshot.webp", "art/sunrise-alive.webp", "art/sunrise-eclipse.webp", "art/sweeper.png", "art/task.png", "art/tubes.webp", "art/we-abc.png", "art/we-babel.png", "art/we-bricks.png", "art/we-creation.png", "art/we-flood.png", "art/we-genesis.png", "art/we-math.png", "art/we-one.png", "art/we-samuel.png", "art/we-sea.png", "art/we-shell.png", "art/we-sources.png", "art/we-sudocode.png", "art/we-terror.png", "art/we-two.png", "art/we-zero-and-one.png", "art/wood-grain.png", "browser-bridge.js", "desktop.css", "desktop.js", "farm-bts-ideas-sources.js", "farm-bts-ideas.css", "fonts/Ancestral-Alphabet.woff", "fonts/Ancestral-Han.woff", "fonts/Ancestral-Hangul.woff", "fonts/Ancestral-Hebrew.woff", "fonts/Ancestral-Mixed.woff", "fonts/Ancestral-Phoenician.woff", "fonts/Ancestral-Practice.woff", "fonts/Ancestral-Proto.woff", "fonts/Ancestral-Pyongyang.woff", "fonts/Ancestral-Telugu.woff", "fonts/Ancestral-Traditional.woff", "fonts/Ancestral-World.woff", "fonts/Jersey10-Regular.ttf", "fonts/Nunito-Bold.woff", "fonts/OFL-Ancestral-Hangul.txt", "fonts/OFL-Ancestral-Pyongyang.txt", "fonts/OFL-Ancestral-Scripts.txt", "fonts/OFL-Nunito.txt", "fonts/OFL.txt", "fonts/side-b-ntn.woff", "handoff.css", "homestead.css", "homestead.js", "icon-192.png", "icon-512.png", "index.html", "lutube/abc-pig.webp", "lutube/abc-wave.webp", "lutube/app.css", "lutube/app.js", "lutube/catalog.js", "lutube/catalog.json", "lutube/friends.js", "lutube/icon.png", "lutube/index.html", "lutube/nunito.woff", "lutube/parent-prompts.js", "lutube/parent-voices.js", "lutube/player.html", "lutube/posters-0.webp", "lutube/posters-1.webp", "lutube/posters-2.webp", "lutube/posters-3.webp", "lutube/posters-4.webp", "manifest.webmanifest", "six-music/ayla.opus", "six-music/battle.opus", "six-music/boss.opus", "six-music/castle.opus", "six-music/cathedral.opus", "six-music/corridors.opus", "six-music/endtime.opus", "six-music/faraway.opus", "six-music/forest.opus", "six-music/friends.opus", "six-music/frog.opus", "six-music/green.opus", "six-music/guardian.opus", "six-music/hymn-of-the-fayth.opus", "six-music/lair.opus", "six-music/last.opus", "six-music/lavos.opus", "six-music/lucca-remastered.opus", "six-music/lucca.opus", "six-music/magus.opus", "six-music/main.opus", "six-music/marle.opus", "six-music/mountain.opus", "six-music/night.opus", "six-music/omen.opus", "six-music/one-winged-angel.opus", "six-music/peaceful.opus", "six-music/peter-gunn.opus", "six-music/presentiment.opus", "six-music/revolution.opus", "six-music/robo.opus", "six-music/ruined.opus", "six-music/schala.opus", "six-music/sealed.opus", "six-music/silent.opus", "six-music/trial.opus", "six-music/undersea.opus", "six-music/wind.opus", "six-music/zeal.opus"].map(path => path === 'index.html' ? scope : new URL(path, scope).href));
const integrity = {"abc-celebrate.js": "sha256-vJqmJEarvi6ldGRbv0WPsxGWNtXgY3DkiSXvIEtDMqw=", "abc-directions.js": "sha256-SFF5Aj2R0YjUlLTIoiP8XQL23IH+PE8YTHtxmt/bG3Q=", "abc-english.js": "sha256-qF38D9DamMVAm+oiGupUxTO8dxydxqpSeb4lTtR1Qe0=", "abc-everly.js": "sha256-TP8ffoME+55e1M9ERsZK3h6aFCnFRHNV/UfUl1i1IYY=", "abc-family-voice.js": "sha256-6jJbmyquYerhyd6el7Gzksp+CWCJR5WTc5ILFvIM1vY=", "abc-listen-en.js": "sha256-a7GBb5RMJWLBdoTY4GF2QWgfMK3XrtKisgfzlh+wP90=", "abc-listen-zh.js": "sha256-SogCdaW1xPW+ag5Gj5BDyQ0Rb81CvGyGXA8eXN5RiaY=", "abc-mandarin.js": "sha256-n0xb5fh5sQ2PE4BiAHh0cqvKNBiJlG264+L6FmyWxrw=", "abc-parents.js": "sha256-h+jLhYJUfNtbxCqfbHa9bsZ/0OTdI4EQvzinux5JSQg=", "abc-pig-3.js": "sha256-bS5YKlxi4+hR9G8b41PxYc3XbrexYgpl5oD+5zlJDQA=", "abc-pig-4.js": "sha256-MxlXdZ0HSoY7gBXsLJjkBV47S3rmDUTBU08PBi8uz38=", "abc-pup-voice.js": "sha256-7yZQGn+6hL7FwK+mC/cyxUoJYB4+yPJsO7Wn5DOTpII=", "app.js": "sha256-9s9YmEd2Ai10OFuDRWkwCAP4mekpmrsMnLb8oj4R25o=", "browser-bridge.js": "sha256-DZZwvb9Fgev5DDvb2Tt39b8VmXYQVtFT3GyxswQhxvM=", "desktop.css": "sha256-ZX+iI2giS6wGwCzYpwioWeqdyKKigyjsmaJk/CUeLak=", "desktop.js": "sha256-7DoA6x4PQIGbKxV23F3TtzgOhIQXrTzJDpWzMQCbwYY=", "farm-bts-ideas-sources.js": "sha256-QaKmAq84oC/uMpqvZloFlTMZVrARsPNSpWPwzCpC+go=", "farm-bts-ideas.css": "sha256-3WRNzsdiLYDpvmq554gK60laTCzBKXbih07DrIeMjUI=", "handoff.css": "sha256-1V6i8zl5Z1Deb/tyVG10PdYupkqMxzNRQe/W8IaYwPw=", "homestead.css": "sha256-lgD9suW7jnpDYE7PvmD+IF1/Gik1w3H6wyTvo5glRZQ=", "homestead.js": "sha256-V92LAOZewzIWMjApFHL4eAqTHJrMwwygGT1+f71MZB8=", "lutube/app.css": "sha256-AtiS2hImKem/WODjgZvyeprZWK3FpbGYQ9Yx6XppBsw=", "lutube/app.js": "sha256-UuYqUApTVXV1cWXJHbwrnVepoBIJFkVghBqjNSBfGdc=", "lutube/catalog.js": "sha256-UEpGCGQwiomcHvqlNO2G9R1792QCRn9z+DE+XVygcKU=", "lutube/friends.js": "sha256-jv9nSqIRR46plR9SXXS8Y0lUYObOAlhzIRaRxnxfAhQ=", "lutube/parent-prompts.js": "sha256-nTxuYa7CBRrq78Xg4m6lXco0iwpaEJuP/T+odouDtWA=", "lutube/parent-voices.js": "sha256-/JKNo7vNdr8AbMIprE74RQrM8+koKB6c50v9VZzT87A=", "six-music/ayla.opus": "sha256-pggI4P4OOL4E76f3Blzn+ercUwErsYKd3K3TVpVa94Q=", "six-music/battle.opus": "sha256-BUpsEsD2rCMUFZVZLqkhqofRPR9grpbBJnANvmP8A5Q=", "six-music/boss.opus": "sha256-QxP4mYqMBLyJuDk3//EhxyyskX5Sd6ZNpAFr3kXq7xg=", "six-music/castle.opus": "sha256-3vXxVmH/Yaf0iPs3qgbdd5f2bhdn9YjT6HmPIS61OL8=", "six-music/cathedral.opus": "sha256-VI1eUwf6nYpd/3DFP6Hl9j7cQwtE5ndFkI36lxxYc90=", "six-music/corridors.opus": "sha256-UkEm2M12YvoELirAo/S/p65Wi92bodnE8iEYgoSUBo0=", "six-music/endtime.opus": "sha256-/sN4dJIsMRNKWXZdP8SlrV5ddOp4jXr7glp3N4eBHts=", "six-music/faraway.opus": "sha256-+vazGVXqZphYvk+kYNpW1ndzXWZdwLgn7d6FmCZ3PYM=", "six-music/forest.opus": "sha256-rmuxQPfpYHQ/DStAXpqxkE0sVsn0tUNJXVs/wWwyh44=", "six-music/friends.opus": "sha256-BGwR1T+V4/1ZY7N2jOqPlpyMP4iU8AEFr7CUaPlld4E=", "six-music/frog.opus": "sha256-nMM9CKIuKY3G22CoUSkBA2uSZq4E+CEjRK0Hv18LNJQ=", "six-music/green.opus": "sha256-mWZzpsnZP6l2p8/Oc1YAogv+Vn0l3TjS/4CyTShR2Kc=", "six-music/guardian.opus": "sha256-C7pFb4hndWP6kgF/rF5XTXtg9wDQyuY/Y74pBXIVYog=", "six-music/hymn-of-the-fayth.opus": "sha256-uq1umK10+lQhsXtadggHNk6tzBBlulBJzd9fDLGd96s=", "six-music/lair.opus": "sha256-g/ntPuMWYHAl/r7RoRDwRZSdCREDIjP/ZaU7oVAz/w4=", "six-music/last.opus": "sha256-C0YfRacLODpXqsv9ex5a/iSiebCIM5WovYCxLVYA9S0=", "six-music/lavos.opus": "sha256-sQwz6+6TLZbbNuIiPMHF/j970c0R8GV7CV2j7YzcNKs=", "six-music/lucca-remastered.opus": "sha256-Ia01hoJQsBUOeGqb8ssgdFFGRVU9G2hkYjMhqzQW+2k=", "six-music/lucca.opus": "sha256-o/6ZqvpsPBHNuYU6kO3bnMqoKNQV5t8Daj2ANHxCRYQ=", "six-music/magus.opus": "sha256-GZ6bEdE/pf6z4VyldwDuQANKfhadRD9WymSioNSTWmw=", "six-music/main.opus": "sha256-vtBG3My+beM5sJUc8rL0egY6zPwFV8w46VgEHEbg9ws=", "six-music/marle.opus": "sha256-hOb/v6SbJPpXejLfVgcUandjcAnW4da3wGVxNNRP9T0=", "six-music/mountain.opus": "sha256-7IRU9QibW+SNAldRpvOAFI3jGMKV0alWvzNiW7b3NuA=", "six-music/night.opus": "sha256-CYY0VqOTRtWa7wCodkTjlzUYSHuu30gNeuyoJtaMjNw=", "six-music/omen.opus": "sha256-ED1PdHydMBYMoZ5us9ogQnhlyLcnTQHSnt9mD8nqz8Y=", "six-music/one-winged-angel.opus": "sha256-gir28AW8i8qfhx0Sa60JOo+UPGAMLdNxFxiEXtYTPC8=", "six-music/peaceful.opus": "sha256-rl3jxabpLGU6hCEB7I/wbUAdTM85v9yxonxB1PhbXpg=", "six-music/peter-gunn.opus": "sha256-HQY9SEeGesi2r2tp6P+wSmVP9YNfFI1+gnYFu2hq9TE=", "six-music/presentiment.opus": "sha256-2IZQBNJEvsSbKN4h/0qhr3CkcR7GOt1i/cFHtTTj/40=", "six-music/revolution.opus": "sha256-7O9km1i6KlvMX2iRTkO/D81wOiwoDTBwJ+yTE2KRk8Y=", "six-music/robo.opus": "sha256-jHMTrqP5+JGLt2DacWXTX0MfdTSGh/s9CV4jXUJXTb8=", "six-music/ruined.opus": "sha256-MSo1odHsLVAz+nO2dPlsJ7vsrMyI8D9cKGKnJErdIws=", "six-music/schala.opus": "sha256-tqnYktRQSWS99TdCjLaxIvQCu44KATjxO6a6tes65CU=", "six-music/sealed.opus": "sha256-6P3917YgpUOHZBGXSTpy81tDlGEJGHOrllvFzPDiDhk=", "six-music/silent.opus": "sha256-bUMYO1rOtuLyeHE172INaI0ILbuS/aRIUp+DikKsA9w=", "six-music/trial.opus": "sha256-PfbMNYwt6hPOlGxYC+CyNqOHIuuJR9hwIhegUeSoxvs=", "six-music/undersea.opus": "sha256-Cmgl0s4ol8Kk0EcAi3vKk6xHxDxSUVBgGP6OwLxVHqA=", "six-music/wind.opus": "sha256-pm6RJYxJ+t1wjVbALbdeINhO0/8ZefGnQ+f0Gx8GA3w=", "six-music/zeal.opus": "sha256-FUrYlu1rXhWBNboLn9tepp0+8Etsn1GPHwq20B7GRJU="};
// Keep one verified copy of the soundtrack across consecutive app updates.
// A changed track or filename gives the whole score a different cache.
const scoreName = prefix + 'score-30b93f9832258e720b74';
const music = url => url.startsWith(scope + 'six-music/');
const download = url => new Request(url, {cache:'reload', credentials:'omit',
  integrity:integrity[url.slice(scope.length)] || ''});
const indexPath = new URL('index.html', scope).pathname;
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const previous = self.registration.active && await caches.match(scope);
    const cache = await caches.open(cacheName);
    try {
      await cache.addAll([...files].filter(url => !music(url)).map(download));
      const page = await cache.match(scope);
      if (!page || !(await page.text()).includes('<meta name="ancestral-build" content="70055c4f5c370baa6918">'))
        throw Error('The page and scripts belong to different releases.');
      const score = await caches.open(scoreName);
      const saved = new Set((await score.keys()).map(r => r.url));
      const tracks = [...files].filter(url => music(url) && !saved.has(url));
      // Bound peak memory on phones. A failed install can reuse complete batches.
      for (let i = 0; i < tracks.length; i += 4)
        await score.addAll(tracks.slice(i, i + 4).map(download));
    } catch (error) {
      await caches.delete(cacheName);
      throw error;
    }
    // Older pages cannot apply a waiting worker on reload. Hand off once,
    // without navigating any open game. Future builds wait for the page.
    if (previous && !(await previous.text()).includes('<meta name="ancestral-build"'))
      await self.skipWaiting();
  })());
});
// Keep the current release alive through a conversation or unsent draft.
// A player can switch to the staged copy without closing the Home Screen app.
self.addEventListener('message', event => {
  if (event.data === 'ancestral-apply' && event.source?.url.startsWith(scope))
    event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName && key !== scoreName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  const track = /^\/bts-house\/score\/v1\/([0-5])\.mp3$/.exec(url.pathname);
  if (url.origin === self.location.origin && track) return event.respondWith(btsAudio(event.request, track[1]));
  if (event.request.mode === 'navigate' && url.origin === self.location.origin &&
      (url.pathname === new URL(scope).pathname || url.pathname === indexPath)) url.href = scope;
  if (!files.has(url.href)) return;
  event.respondWith(caches.open(music(url.href) ? scoreName : cacheName)
    .then(async cache => (await cache.match(url.href)) || fetch(event.request)));
});

// A push is only a wake-up. Ask the same origin for this subscription's
// invitation using its scoped, revocable read key. Never show a sender's
// name or a household message on the lock screen.
const gameMarker=new URL('./foosball-bell',scope).href;
const gameReceipt=new URL('./foosball-last',scope).href;
const inviteId=id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id);
const gameCache=()=>caches.open('ancestral-foosball-push');
const icon=new URL('icon-192.png',scope).href;
async function foosballAlert(){
  const cache=await gameCache(),marker=await cache.match(gameMarker);
  if(!marker)return false;
  const {id,family,key}=await marker.json();
  if(!inviteId(id)||typeof family!=='boolean'||typeof key!=='string'||!/^[a-f0-9]{64}$/.test(key))return false;
  const response=await fetch(new URL('./api/together',scope).href,{
    method:'POST',credentials:'omit',cache:'no-store',redirect:'error',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({id,family,key,op:'foosball-alert'})
  });
  if(!response.ok)return false;
  const {alert}=await response.json();
  if(!inviteId(alert?.id)||!['invite','cancel'].includes(alert.kind))return false;
  const kind=alert.kind,value=kind+':'+alert.id;
  const latest=await cache.match(gameMarker);
  if(!latest||(await latest.json()).key!==key)return false;
  // Other bells can share this endpoint. Don't announce an old game again.
  if(await (await cache.match(gameReceipt))?.text()===value)return false;
  let body;
  if(alert.game==='tilt'){
    body=kind==='invite'?'You’ve been invited to dance at Tilt.':'That Tilt dance invitation ended. Maybe next time.';
  }else if(alert.game==='abc'){
    body=kind==='invite'?'You’ve been invited to play ABC House.':'That ABC House invitation ended. Maybe next time.';
  }else{
    body=kind==='invite'?'You’ve been invited to play foosball.':'Sorry, they walked away. Maybe next time.';
  }
  await self.registration.showNotification('Ancestral',{
    body,tag:'foosball',renotify:true,icon,data:{id:alert.id,kind}
  });
  await cache.put(gameReceipt,new Response(value));
  return true;
}
// The player key stays in the game. This worker can see only unread
// message numbers for this one installation. The baseline skips old chats.
const whatMarker=new URL('./what-bell',scope).href;
const whatCache=()=>caches.open('ancestral-what-push');
async function whatAlert(cache,marker){
  const {id,token,key,latest}=marker;
  if(!inviteId(id)||!inviteId(token)||typeof key!=='string'||!/^[a-f0-9]{64}$/.test(key)||
      !Number.isSafeInteger(latest)||latest<0)return false;
  const active=async()=> (await (await cache.match(whatMarker))?.json())?.token===token;
  const receipt=whatMarker+'/'+token;
  const after=Math.max(latest,Number(await (await cache.match(receipt))?.text()||0));
  if(!Number.isSafeInteger(after))return false;
  const response=await fetch(new URL('./api/together',scope).href,{
    method:'POST',credentials:'omit',cache:'no-store',redirect:'error',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({id,family:true,key,op:'what-alert'})
  });
  if([401,403,410].includes(response.status)){
    if(await active()){
      await cache.delete(whatMarker);
      await cache.delete(receipt);
      if(self.registration.getNotifications)for(const n of await self.registration.getNotifications())
        if(n.tag.startsWith('what:'+token+':'))n.close();
      for(const client of await self.clients.matchAll({type:'window'}))
        if(client.url.startsWith(scope))client.postMessage({type:'what-revoked',token});
    }
    return false;
  }
  if(!response.ok)throw Error('What? unavailable');
  const {unreadIds}=await response.json();
  if(!Array.isArray(unreadIds)||unreadIds.length>512||unreadIds.some(id=>!Number.isSafeInteger(id)||id<=0))return false;
  let posted=0;
  for(const id of [...new Set(unreadIds)].sort((a,b)=>a-b)){
    if(id<=after)continue;
    if(!await active())break;
    const tag='what:'+token+':'+id;
    await self.registration.showNotification('What?',{
      body:'New message in What?',tag,icon,data:{token}
    });
    // A concurrent sign-out must not leave a late notification behind.
    if(!await active()){
      for(const n of await self.registration.getNotifications({tag}))n.close();
      break;
    }
    await cache.put(receipt,new Response(String(id)));
    posted++;
  }
  return posted;
}
let queued=0,covered=0;
async function wake(ticket){
  const cache=await whatCache();
  let marker;
  try{marker=await (await cache.match(whatMarker))?.json();}catch{}
  const games=foosballAlert().catch(()=>false);
  let posted=false;
  if(marker){
    try{posted=await whatAlert(cache,marker);}
    catch{try{posted=await whatAlert(cache,marker);}catch{}}
  }
  // The first check can deliver several messages for pushes already
  // queued together. Don't turn the other wakes into phantom mail.
  const shown=Number(await games)+Number(posted);
  if(shown){
    covered=Math.min(queued,Math.max(ticket-1,covered)+shown);
    return;
  }
  if(ticket<=covered)return;
  const mail=!!await (await caches.open('ancestral-mail-push')).match(new URL('./mail-bell',scope).href);
  // A duplicate wake on the What? subscription isn't a porch ring.
  if(marker&&!mail)return;
  await self.registration.showNotification('Ancestral',{
    body:mail?'You have new mail.':'Someone rang the bell at home.',tag:mail?'mail':'porch',icon
  });
}
// Serialize checks so a delayed invitation response cannot overwrite a cancellation.
let pending=Promise.resolve();
self.addEventListener('push',event=>{
  const ticket=++queued,check=()=>wake(ticket);
  pending=pending.then(check,check);
  event.waitUntil(pending);
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    const list=await self.clients.matchAll({type:'window'});
    const home=list.find(c=>c.url.startsWith(scope));
    if(event.notification.tag.startsWith('what:')){
      const {token}=event.notification.data||{};
      const value=Number(event.notification.tag.split(':')[2]);
      const number=Number.isSafeInteger(value)&&value>0?value:0;
      const marker=await (await whatCache()).match(whatMarker);
      const open=inviteId(token)&&marker&&(await marker.json()).token===token;
      if(!home)return self.clients.openWindow(scope+(open?'#what='+token+(number?'.'+number:''):''));
      await home.focus();
      if(open)home.postMessage({type:'what-open',token,number});
      return;
    }
    if(event.notification.tag==='foosball'){
      const {id,kind}=event.notification.data||{};
      const cache=await gameCache();
      const open=kind==='invite'&&inviteId(id)&&await cache.match(gameMarker)&&
        await (await cache.match(gameReceipt))?.text()==='invite:'+id;
      if(!home)return self.clients.openWindow(scope+(open?'#foosball='+id:''));
      await home.focus();
      if(open)home.postMessage({type:'foosball-open',id});
      return;
    }
    const mail=event.notification.tag==='mail';
    if(!home)return self.clients.openWindow(scope+(mail?'#mail':'#letters'));
    await home.focus();home.postMessage(mail?'mail-open':'porch-open');
  })());
});

// Cache complete recordings on demand, independently of the installed game.
// WebKit probes with short byte ranges even when the network is offline.
const btsHashes = [
  '38lhGNldUJhuw5yFzJ6lUow50YzPBZgy2+HAzQH3cl0=',
  'MDBk3kV7OMYuG7AJ22lD1+lLSHiKajcvS2hhT7pUTcI=',
  '2vh/XhS9OQ3KwMV7of0oIBpD16DxAkBaK1Ko869uyQc=',
  'ACDbfMFwF48ofJdVBoiT6i/v1KcwApv3Wv2ZgxCdH48=',
  '4QQxRPZPQi3e4oxsLdQiblXhsqfzkamxBbTp7OUyDoM=',
  'raV+26BPa+4YYX07zFxqcdXsekqkt6e+hAkpRAONymY='
];
const btsPending = new Map();
async function btsFile(url, i) {
  const cache = await caches.open('bts-house-score-v1').catch(() => null);
  const hit = await cache?.match(url);
  if (hit) return hit.blob();
  const res = await fetch(url, {integrity:'sha256-' + btsHashes[i], credentials:'omit', redirect:'error'});
  if (res.status !== 200) throw Error('Recording unavailable');
  const blob = await res.blob();
  if (cache) await cache.put(url, new Response(blob)).catch(() => {});
  return blob;
}
async function btsAudio(req, i) {
  const url = new URL(req.url);
  url.search = '';
  if (!btsPending.has(i))
    btsPending.set(i, btsFile(url.href, i).finally(() => btsPending.delete(i)));
  const file = await btsPending.get(i);
  const headers = {'Content-Type':'audio/mpeg', 'Accept-Ranges':'bytes', 'Content-Length':String(file.size)};
  const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('Range') || '');
  if (!r || (!r[1] && !r[2])) return new Response(file, {headers});
  const start = r[1] ? +r[1] : Math.max(0, file.size - Number(r[2]));
  const end = r[1] && r[2] ? Math.min(Number(r[2]), file.size - 1) : file.size - 1;
  if (start > end) return new Response(null, {status:416, headers:{'Content-Range':'bytes */' + file.size}});
  headers['Content-Length'] = String(end - start + 1);
  headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + file.size;
  return new Response(file.slice(start, end + 1), {status:206, headers});
}
