# 42.0 · 三语文字改动清单

42.0 把三种语言的界面文字各通读了一遍，这里逐条列出改了什么。做法：同一样东西只留一个叫法；读不通、单复数不对、和界面对不上的改掉；其余不动。共 270 条。

另有几十处是跟着画面一起改的（下完棋之后那一页、谜题和课程的标题等），见 [v42-0-plan.md](v42-0-plan.md)。

## 统一了的叫法

| 中文 | 英文 | 日文 |
|---|---|---|
| 课程（原来也叫「教学」） | win chance（原来有四种说法） | 振り返り（原来也叫「検討」「レビュー」） |
| 谜题（原来也叫「题目」） | repertoire（原来也叫 opening book） | 定跡書（原来也叫「レパートリー」「定跡帳」） |
| 失着（原来也叫「错着」） | My mistakes（原来也叫 personal book） | マイ失着（原来也叫「ミス帳」） |
| 精准度（原来也叫「准确率」） | Endgames（原来也叫 Endings） | 正確度（原来也叫「精度」） |
| 逼和（原来也叫「僵局」） | Undo（原来也叫 Take back） | チェック・キング（原来也写「王手」「王」） |

课文和名局注释的日文正文里还有一些「王手」，这一版没有动。

## 中文（67 条）

| 键 | 原来 | 现在 |
|---|---|---|
| `gs.intro` | 轮到你这一方时，先在棋盘上猜一步，再看大师走的。和原着一样得满分；不一样，按引擎算出的胜率差扣分，分级与复盘相同。蓝箭头是你猜的那一步。 | 轮到你这一方时，先在棋盘上猜一步，再看大师走的。和原谱一样得满分；不一样，按引擎算出的胜率差扣分，分级与复盘相同。棋盘上的箭头是你猜的那一步。 |
| `side.puzzleList` | 题目列表 | 谜题列表 |
| `aria.puzzleList` | 题目列表 | 谜题列表 |
| `theme.title` | 题目主题 | 谜题主题 |
| `pz.noneInTier` | 该难度下暂无题目 | 该难度下暂无谜题 |
| `theme.loading` | 正在载入这个主题的题目… | 正在载入这个主题的谜题… |
| `tip.lesson.practice` | 去做同一母题的题目，课上只练了一次 | 去做同一母题的谜题，课上只练了一次 |
| `ob.oftenSub` | 做 6 道题定级，配好对手和题目难度 | 做 6 道题定级，配好对手和谜题难度 |
| `rv.md.accuracyLine` | - **准确率**：白方 {0} · 黑方 {1} | - **精准度**：白方 {0} · 黑方 {1} |
| `rv.md.mistakesHead` | ## 错着 | ## 失着 |
| `rv.md.none` | 这局没有错着。 | 这局没有失着。 |
| `rv.md.trainingNote` | 每个错着一局，从走错之前的局面开始，一步就是更好的那步。存成 .pgn 拖回窗口，就能放进棋谱库或开局谱。 | 每个失着一局，从走错之前的局面开始，一步就是更好的那步。存成 .pgn 拖回窗口，就能放进棋谱库或开局书。 |
| `tip.reportMd` | 把复盘存成 Markdown：结论、每步评分、错着原因与训练棋谱 | 把复盘存成 Markdown：结论、每步评分、失着原因与训练棋谱 |
| `eg.goalPromote` | 目标：让兵升变 —— 升变出的后不会被马上吃掉，就算赢下 | 目标：让兵升变。升变出的后不会被马上吃掉，就算赢下 |
| `eg.goalWin` | 目标：取胜 —— 将死对方；或吃到对方只剩一个王，而你还留着后或车 | 目标：取胜。将死对方；或吃到对方只剩一个王，而你还留着后或车 |
| `eg.goalDraw` | 目标：守和 —— 逼和、子力不足、三次重复、50 回合都算；对方只剩一个王也算 | 目标：守和。逼和、子力不足、三次重复、50 回合都算；对方只剩一个王也算 |
| `eg.slip` | {0}要领：{1} —— 按 Z（悔棋）退回这一步再想。 | {0}要领：{1}。按 Z（悔棋）退回这一步再想。 |
| `eg.helped` | 达成了 —— 用过悔棋或提示，这一个排进复习 | 达成了，不过用过悔棋或提示，这一个排进复习 |
| `pz.goalReal` | {0} · 满盘 {1} 个子，白先 —— 只有这一步能得子（净得 {2} 分） | {0} · 满盘 {1} 个子，白先，只有这一步能得子（净得 {2} 分） |
| `pz.goalDef` | {0} · 黑方下一步就要将死你 —— 找出接得住的一手 | {0} · 黑方下一步就要将死你，找出接得住的一手 |
| `pz.goalDefB` | {0} · 白方下一步就要将死你 —— 找出接得住的一手 | {0} · 白方下一步就要将死你，找出接得住的一手 |
| `pz.goalDraw` | {0} · 白方已经输定了 —— 把最后能动的子送出去，对方一吃就成僵局 | {0} · 白方已经输定了，把最后能动的子送出去，对方一吃就是逼和 |
| `pz.notDrawn` | 这一手和不了 —— 想想怎么逼成僵局或长将 | 这一手和不了 —— 想想怎么逼和或长将 |
| `keys.go` | 前往：今天、下棋、训练、棋谱、我的 | 前往：今天、下棋、训练、我的 |
| `rv.sum.turnBack` | {0}：第 {1} 步让你的胜率从 {2}% 掉到 {3}%，局面一度到了我这边——后来你又扳了回来。 | {0}：第 {1} 步让你的胜率从 {2}% 掉到 {3}%，局面一度到了我这边；后来你又扳了回来。 |
| `rv.sum.drop` | {0}：这盘最要紧的是第 {1} 步——你的胜率从 {2}% 掉到 {3}%。 | {0}：这盘最要紧的是第 {1} 步，你的胜率从 {2}% 掉到 {3}%。 |
| `rv.clockAmple` | 这步想了 {0}，时间也够——错在想法上，不在时间 | 这步想了 {0}，时间也够：错在想法上，不在时间 |
| `rv.sum.flagDrawn` | 超时输在一个差不多均势的局面（胜率 {0}%）—— 时间比局面先用完了。 | 局面差不多均势（胜率 {0}%），时间先用完了。 |
| `ng.match` | 连战 {0} ： {1} | 连战 {0}–{1} |
| `go.match` | 连战 {0} 盘，{1} ： {2} | 连战 {0} 盘，{1}–{2} |
| `side.learn` | 教学 | 课程 |
| `act.clearLearn` | 清除教学进度 | 清除课程进度 |
| `lm.progressReset` | 教学进度已重置 | 课程进度已重置 |
| `dlg.resetLearn` | 清空全部教学进度，从第一课重新开始？ | 清空全部课程进度，从第一课重新开始？ |
| `dlg.resetLearnTitle` | 重置教学 | 重置课程 |
| `tip.learn.reset` | 清空教学进度，从第一课重新开始 | 清空课程进度，从第一课重新开始 |
| `st.learn` | 教学模式 | 上课中 |
| `rec.lessons` | 教学还剩 {1} 课未完成（已完成 {0}）—— 打好基础再回来对弈 | 课程还剩 {1} 课未完成（已完成 {0}）—— 打好基础再回来对弈 |
| `role.student` | 学员（执白） | 你（执白） |
| `lm.toBeginnerAi` | 去人机·新手 | 去下第一盘 |
| `lm.firstGame` | 人机对弈 · 新手 —— 开始你的第一局！ | 第一盘开始，对手是皮普。 |
| `diag.weakest` | 该练的是{0} —— 这一段每手平均亏 {1} 厘兵，比你最好的那一段多亏 {2}。 | 该练的是{0}：这一段每手平均亏 {1} 厘兵，比你最好的那一段多亏 {2}。 |
| `lib.listHint` | 点一局载入棋盘 —— 复盘结果一起带过去，引擎不会重跑一遍。 | 点一局载入棋盘，复盘结果一起带过去，引擎不会重跑一遍。 |
| `lib.noneClaimed` | 一局都没认出是你下的 —— 填上你在棋谱里的名字就能认出来 | 一局都没认出是你下的，填上你在棋谱里的名字就能认出来 |
| `about.licenseText` | GPLv3 —— 自由软件，源码随发布提供 | GPLv3，自由软件，源码随发布提供 |
| `keys.step` | 翻棋谱：上一手 / 下一手（光标模式里是移动光标） | 上一手 / 下一手（光标模式里是移动光标） |
| `keys.ends` | 翻棋谱：回到开局 / 跳到最新（光标模式里是跳到角上） | 回到开局 / 跳到最新（光标模式里是跳到角上） |
| `keys.tab` | 在界面控件之间移动焦点（浏览器行为，本应用不占用） | 在界面控件之间移动焦点 |
| `study.ofNoNote` | 第 {0} 手 · {1} （这一手没有注释） | 第 {0} 手 · {1}（这一手没有注释） |
| `tip.replay.prev` | 上一着 （←） | 上一着（←） |
| `tip.replay.next` | 下一着 （→） | 下一着（→） |
| `tip.puzzle.next` | 下一道：先清欠的复习，再按你的水平出 （N） | 下一道：先清欠的复习，再按你的水平出（N） |
| `tip.panel.toggle` | 侧栏 （P） | 侧栏（P） |
| `tip.promote.q` | 升变为后 （Q） | 升变为后（Q） |
| `tip.promote.b` | 升变为象 （B） | 升变为象（B） |
| `tip.promote.r` | 升变为车 （R） | 升变为车（R） |
| `tip.promote.n` | 升变为马 （N） | 升变为马（N） |
| `tip.replay.start` | 开局 （Home） | 开局（Home） |
| `tip.hint` | 引擎提示 （H） | 引擎提示（H） |
| `tip.undo` | 悔棋 （Z） | 悔棋（Z） |
| `tip.newGame` | 新对局 （N） | 新对局（N） |
| `tip.puzzle.answer` | 标出当前一步的正解 （H） | 标出当前一步的正解（H） |
| `tip.puzzle.hint` | 标出这一步要动的子，不算错 （H） | 标出这一步要动的子，不算错（H） |
| `tip.replay.end` | 终局 （End） | 终局（End） |
| `tip.lesson.restart` | 重来本课任务 （R） | 重来本课任务（R） |
| `tip.puzzle.retry` | 重新开始本题 （R） | 重新开始本题（R） |
| `tip.puzzle.skip` | 定级中跳过本题，记为未做出 （H） | 定级中跳过本题，记为未做出（H） |

## English（74）

| 键 | 原来 | 现在 |
|---|---|---|
| `resignMe` | I was {0} points of material down, so I resigned. | I was {0} down in material, so I resigned. |
| `resignYouUp` | When you resigned you were still {0} points of material up. | When you resigned you were still {0} up in material. |
| `resignYouDown` | When you resigned you were {0} points of material down. | When you resigned you were {0} down in material. |
| `flagDraw` | Time ran out, but what the other side had left cannot mate: a draw. | Time ran out, but the other side did not have enough left to mate: a draw. |
| `motif` | {1} missed a {2} | {1} missed this: {2} |
| `chance` | There was a {2} here; you played {1} | There was a chance here ({2}); you played {1} |
| `ex.betterMotif` | It is a {1} | The idea: {1} |
| `win` | Your winning chance went from {0}% to {1}%. | Your win chance went from {0}% to {1}%. |
| `cleanP` | No move cost you much of your winning chance. | No move cost you much of your win chance. |
| `keys.go` | Go to: Today, Play, Train, Games, Me | Go to: Today, Play, Train, Me |
| `gs.intro` | When it is your side\u2019s turn, guess a move on the board, then see what the master played. The master\u2019s move scores full marks; any other move loses the win-percentage points the engine says it gives away, graded as in the review. The blue arrow is your guess. | When it is your side’s turn, guess a move on the board, then see what the master played. The master’s move scores full marks; any other move loses the points of win chance the engine says it gives away, graded as in the review. The arrow on the board is your guess. |
| `pz.mine.repeat` | That is exactly the move that lost the game its edge | That is the very move that went wrong in the game |
| `pz.mine.repeatWhy` | That is exactly the move that lost the game its edge —— {0} | That is the very move that went wrong in the game — {0} |
| `pz.mine.strongerCost` | The engine has a stronger move here —— {0} | The engine has a stronger move here — {0} |
| `study.ofNote` | Move {0} · {1} —— {2} | Move {0} · {1} — {2} |
| `lib.skipped` | {0:game\|games} could not be read and {0:was\|were} left out | Left out {0:unreadable game\|unreadable games} |
| `week.down` | {0} games in the last 7 days, {1} mistakes a game; {2} the 7 days before — fewer. | {0:game\|games} in the last 7 days, {1} mistakes a game; {2} the 7 days before — fewer. |
| `week.up` | {0} games in the last 7 days, {1} mistakes a game; {2} the 7 days before — more. | {0:game\|games} in the last 7 days, {1} mistakes a game; {2} the 7 days before — more. |
| `week.same` | {0} games in the last 7 days, {1} mistakes a game; {2} the 7 days before — about the same. | {0:game\|games} in the last 7 days, {1} mistakes a game; {2} the 7 days before — about the same. |
| `msg.analysis.doneMoments` | Review complete · {0} key moments | Review complete · {0:key moment\|key moments} |
| `daily.toFirst` | {0} lessons to your first game | {0:lesson\|lessons} to your first game |
| `rep.added` | {0} added ({1} already in the book) | {0:line\|lines} added ({1} already in your repertoire) |
| `rep.addedNone` | All {0} were already in the book | Nothing added: {0:line is\|lines are} already in your repertoire |
| `rep.dropped` | The book holds {0}; the {1} oldest dropped out | Your repertoire holds {0} lines; {1:line\|lines} dropped out, oldest first |
| `rep.gapsTitle` | Openings you play that the book says nothing about: | Openings you play that your repertoire does not cover: |
| `lib.dropped` | The library holds {0}; the {1} oldest imports were pushed out | The library holds {0} games; {1:old import was\|old imports were} pushed out |
| `lib.dropAsk` | The library holds {0} games. Importing these pushes out the {1} oldest imports, with their reviews. Go ahead? | The library holds {0} games. Importing these pushes out the oldest {1:import\|imports}, with their reviews. Continue? |
| `an.replaceAsk` | The game on the board will be replaced by a blank board. Go on? | The game on the board will be replaced by a blank board. Continue? |
| `dlg.clearSave` | Clear everything? Your record, ratings, mistakes, lessons, game library, opening book and settings are deleted and cannot be brought back. To keep a copy, cancel and export all data first. | Clear everything? Your record, ratings, mistakes, lessons, game library, repertoire and settings are deleted and cannot be brought back. To keep a copy, cancel and export all data first. |
| `rv.md.trainingNote` | One game per mistake, starting from the position before it, with the better move as its one move. Save it as a .pgn and drop it on the window to put it in the library or the opening book. | One game per mistake, starting from the position before it, with the better move as its one move. Save it as a .pgn and drop it on the window to put it in the library or your repertoire. |
| `msg.learning.imported` | Merged — the personal book now holds {0:drill\|drills} | Merged — My mistakes now holds {0:drill\|drills} |
| `tip.learning.export` | Save the personal book, review queue, lesson progress and record as one file | Save your mistakes, review queue, lesson progress and record as one file |
| `lm.toBeginnerAi` | Play the Beginner engine | Play your first game |
| `lm.firstGame` | Beginner engine — time for your first game! | Your first game — your opponent is Pip |
| `eg.slip` | {0} The idea: {1} — press Z (Take back) to try that move again. | {0} The idea: {1} — press Z (Undo) to try that move again. |
| `keys.undo` | Take back a move | Undo a move |
| `eg.reviewN` | Review {0} due | Review the {0} due |
| `pz.grp.endgame` | Endings | Endgames |
| `tip.grp.endgame` | The move in rook, queen, minor-piece and pawn endings | The move in rook, queen, minor-piece and pawn endgames |
| `diag.trainEnd` | Train endings in the endgame camp | Train endgames in the endgame camp |
| `dlg.resign` | {0} resigns and ends the game? | Resign as {0} and end the game? |
| `idle.draw` | Sides are drawn when you start. | Sides are picked at random when you start. |
| `live.pieceW` | W{0} | White {0} |
| `live.pieceB` | B{0} | Black {0} |
| `xp.back` | Back to after {0} ({1:game\|games}) | Back to the position after {0} ({1:game\|games}) |
| `tip.learn` | Every ? and ?? of this game as Try again, one after another | Retry every ? and ?? of this game, one after another |
| `rv.bankTip` | Add this turning point to My mistakes, same rules as the automatic miner | Add this turning point to My mistakes, like the ones added automatically |
| `rv.verdict.oneBlunder` | One blunder decided it — find it, and next game costs you nothing | One blunder decided it — find it, and you can avoid it next game |
| `rv.sum.reversed` | You stood at {0}% (move {1}) and this won game turned round. | You stood at {0}% (move {1}), but this won game slipped away. |
| `rv.sum.turnBack` | {0}: move {1} took your win chance from {2}% to {3}% and the game was mine for a while — then you turned it back. | {0}: Move {1} took your win chance from {2}% to {3}% and the game was mine for a while — then you turned it back. |
| `run.over.strikes` | Out of misses | That was the third miss |
| `pz.reviewSub` | Missed puzzles come back at once, then again days after you solve them | Missed puzzles come back at once, then again a few days after you solve them |
| `lib.unplayable` | {0:game\|games} could not be replayed and were skipped \u2014 the PGN itself does not hold up | {0:game\|games} could not be replayed and were skipped — the PGN itself is faulty |
| `msg.save.cleared` | Everything cleared; reopening | Everything cleared — reopening… |
| `an.needNet` | A Lichess game needs the network: turn on syncing in Settings · Data first | A Lichess game needs the network: turn on “Allow online sync” in Settings · Data first |
| `daily.finAll` | All three are done. Play another game if you want more | All three are done. Play another game if you want more. |
| `daily.finMeta` | Play another game if you want more | Play another game if you want more. |
| `rv.show.losesFor` | By here you have lost {0} and got only {1} back. | By this point you have lost material: {0} for {1}. |
| `rv.show.missedFor` | By here you could have won {0} for {1}. | By this point you could have won material: {0} for {1}. |
| `rv.show.mated` | By here you are checkmated. | By this point you are checkmated. |
| `rv.show.missedMate` | By here you could have given checkmate. | By this point you could have given checkmate. |
| `rv.show.uncastled` | By here your king has moved and can no longer castle. | By this point your king has moved and can no longer castle. |
| `rv.show.chased` | By here your {0} has been chased away, and they gained a move. | By this point your {0} has been chased away, and they gained a move. |
| `rv.show.chase` | By here their {0} would have been chased away, and you gained a move. | By this point their {0} would have been chased away, gaining you a move. |
| `rv.show.loses` | By here you have lost, for nothing: {0}. | By this point you have lost, for nothing: {0}. |
| `rv.show.missed` | By here you could have won, for nothing: {0}. | By this point you could have won, for nothing: {0}. |
| `pz.rf.drop` | After {0} your winning chance goes from {1}% to {2}%. | After {0} your win chance goes from {1}% to {2}%. |
| `rv.sum.resignAhead` | You resigned with a {0}% winning chance: this game was still yours to play. | You resigned with a {0}% win chance: this game was still yours to play. |
| `rv.sum.drop` | {0}: The move that mattered most was move {1} — your chance to win went from {2}% to {3}%. | {0}: The move that mattered most was move {1} — your win chance went from {2}% to {3}%. |
| `rv.sum.clean` | {0}: None of your moves this game let your chance to win slip by much. | {0}: None of your moves this game let your win chance slip by much. |
| `rv.sum.side` | The turning point was {0}: {1}'s chance to win went from {2}% to {3}%. | The turning point was {0}: {1}'s win chance went from {2}% to {3}%. |
| `rv.sum.calm` | No move in this game let either side's chance to win slip by much. | No move in this game let either side's win chance slip by much. |
| `tip.accuracy` | From the change in win probability on each move — the same measure online sites call accuracy | From the change in win chance on each move — the same measure online sites call accuracy |
| `msg.storage.corrupt` | One record could not be read ({0}). It has been set aside as it was, not overwritten; Settings → All data → Export carries it along. | One record could not be read ({0}). It has been set aside as it was, not overwritten; Settings → Data → Export all data carries it along. |

## 日本語（129）

| 键 | 原来 | 现在 |
|---|---|---|
| `keys.go` | 移動：今日・対局・特訓・棋譜・マイ | 移動：今日・対局・特訓・マイ |
| `gs.intro` | 自分の側の番が来たら、まず盤上で一手を予想し、それから名手の指し手を見ます。原譜と同じなら満点、違えばエンジンが示す勝率の差だけ減点します。評価の区分は振り返りと同じです。青い矢印があなたの予想です。 | 自分の側の番が来たら、まず盤上で一手を予想し、それから名手の指し手を見ます。原譜と同じなら満点、違えばエンジンが示す勝率の差だけ減点します。評価の区分は振り返りと同じです。盤上の矢印はあなたの予想です。 |
| `go.reviewed` | 検討済み | 振り返り済み |
| `go.see` | 検討を見る | 振り返りを見る |
| `rv.title` | 対局レビュー | 対局の振り返り |
| `act.reportMd` | レビューをテキストで書き出し | 振り返りをテキストで書き出し |
| `act.reportJson` | レビューをデータで書き出し | 振り返りをデータで書き出し |
| `act.reportExport` | レビューを画像で書き出し | 振り返りを画像で書き出し |
| `rv.exportTextTitle` | レビューの書き出し | 振り返りの書き出し |
| `rv.exportTitle` | レビュー画像の書き出し | 振り返り画像の書き出し |
| `W.ja.ready` | 検討が終わりました | 振り返りが終わりました |
| `rv.rep.empty` | {0}のレパートリーはまだありません。この対局の序盤を記録しますか？ | {0}の定跡書はまだありません。この対局の序盤を記録しますか？ |
| `rv.rep.silent` | {0} 手目の {1}：レパートリーはまだここまで書かれていません | {0} 手目の {1}：定跡書はまだここまで書かれていません |
| `rv.rep.differs` | {0} 手目：レパートリーは {1}、この対局は {2} | {0} 手目：定跡書は {1}、この対局は {2} |
| `rv.rep.silentT` | 手順違いでレパートリーに合流しました。{0} 手目の {1}：まだここまで書かれていません | 手順違いで定跡書に合流しました。{0} 手目の {1}：まだここまで書かれていません |
| `rv.rep.differsT` | 手順違いでレパートリーに合流しました。{0} 手目：レパートリーは {1}、この対局は {2} | 手順違いで定跡書に合流しました。{0} 手目：定跡書は {1}、この対局は {2} |
| `rv.rep.add` | レパートリーに追加 | 定跡書に追加 |
| `rv.rep.addBest` | レパートリーに追加（{0} 手目は {1}） | 定跡書に追加（{0} 手目は {1}） |
| `daily.repdue` | レパートリーを {0} 手復習 | 定跡書を {0} 手復習 |
| `daily.why.repdue` | 今日復習するレパートリーの手 | 今日復習する定跡書の手 |
| `dlg.clearSave` | すべての保存データを消去しますか？戦績、レーティング、間違えた問題、レッスンの進み、ライブラリ、定跡帳、設定がすべて消え、元に戻せません。残しておくなら、いったんやめて先に「すべてのデータを書き出し」を選んでください。 | すべての保存データを消去しますか？成績、レーティング、間違えた問題、レッスンの進捗、ライブラリ、定跡書、設定がすべて消え、元に戻せません。残しておくなら、いったんやめて先に「すべて書き出す」を選んでください。 |
| `msg.storage.corrupt` | 読み出せない記録があります（{0}）。そのまま退避し、上書きはしていません。設定の「すべてのデータ → 書き出し」に含まれます。 | 読み出せない記録があります（{0}）。そのまま退避し、上書きはしていません。設定の「すべて書き出す」に含まれます。 |
| `an.boardNote` | 空の盤：自由に指したり局面を作ったりでき、エンジンが 3 本の読み筋を示します。戦績には入りません | 空の盤：自由に指したり局面を作ったりでき、エンジンが 3 本の読み筋を示します。成績には入りません |
| `dlg.importLearning` | 学習データを読み込む：この端末の進度と統合し、どちらも上書きしません。 | 学習データを読み込む：この端末の進捗と統合し、どちらも上書きしません。 |
| `rep.addedNone` | この {0} 本はすべてすでに書にあります | この {0} 本はすべて定跡書にあります |
| `rep.badGames` | {0} 局は読めなかったので飛ばしました。残りは書に入れました | {0} 局は読めなかったので飛ばしました。残りは定跡書に入れました |
| `rep.saveFailed` | 定跡書の復習の進捗を保存できませんでした（{0}）。書の手順そのものは無事です。 | 定跡書の復習の進捗を保存できませんでした（{0}）。定跡書の手順は無事です。 |
| `rep.gapsTitle` | 指しているのに定跡書にない開局： | 指しているのに定跡書にないオープニング： |
| `rep.importW` | 先手の定跡書を読み込む | 白番の定跡書を読み込む |
| `rep.importB` | 後手の定跡書を読み込む | 黒番の定跡書を読み込む |
| `rep.bySide` | 先手 {0} · 後手 {1} | 白番 {0} · 黒番 {1} |
| `focus.endgame` | 終盤：終盤キャンプ {0} 局面 | 終盤：エンドゲーム道場 {0} 局面 |
| `diag.trainEnd` | 終盤キャンプでこの段階を練習 | エンドゲーム道場でこの段階を練習 |
| `msg.learning.imported` | 統合しました —— ミス帳は現在 {0} 問 | 統合しました —— マイ失着は現在 {0} 問 |
| `tip.learning.export` | ミス帳・復習キュー・レッスンの進度・成績をひとつのファイルに保存 | マイ失着・復習キュー・レッスンの進捗・成績をひとつのファイルに保存 |
| `lib.minedDone` | {0} 局を振り返り、ミス帳に {1} 問を加えました | {0} 局を振り返り、マイ失着に {1} 問を加えました |
| `msg.mined` | 失着 {0} 件をドリルに収録 | 失着 {0} 件をマイ失着に収録 |
| `lib.rowAcc` | 精度 {0}% | 正確度 {0}% |
| `diag.acc` | 平均精度 | 平均正確度 |
| `diag.phase` | 局面別 | 段階別 |
| `diag.noWeakest` | 三つの局面に大きな差はありません。 | 三つの段階に大きな差はありません。 |
| `diag.weakest` | 鍛えるべきは{0}。1 手あたり {1} センチポーン失っており、最も良い局面より {2} 多く損しています。 | 鍛えるべきは{0}。1 手あたり {1} センチポーン失っており、最も良い段階より {2} 多く損しています。 |
| `diag.localNote` | この端末の対局は結果・精度・オープニングで数えます。局面別と失着の手数は、1 手ごとの振り返りが残っている {0} 局だけで計算します。 | この端末の対局は結果・正確度・オープニングで数えます。段階別と失着の手数は、1 手ごとの振り返りが残っている {0} 局だけで計算します。 |
| `msg.analysis.deepStopped` | 深掘りは中止、一部の手はクイックスキャンで評価 | 精密な振り返りは中止、一部の手は簡易評価です |
| `lib.deepable` | {0} 局は速読みの振り返りだけです。精密に振り返り直せます | {0} 局は簡易な振り返りだけです。精密に振り返り直せます |
| `tip.libDeepen` | この一局を最初の速読みより丁寧に振り返り直し、そこから出た問題も直します | 簡易な振り返りだけのこの一局を精密に振り返り直し、そこから作った問題も修正します |
| `msg.analysis.doneMoments` | 振り返り完了 · キーモーメント {0} 個 | 振り返り完了 · 重要な局面 {0} か所 |
| `lm.toBeginnerAi` | エンジン対局・入門へ | エンジン対局（やさしい）へ |
| `lm.firstGame` | エンジン対局 · 入門 —— 最初の一局を始めましょう！ | エンジン対局 · やさしい —— 最初の一局を始めましょう！ |
| `persona.principled` | 定石どおり | 定跡どおり |
| `train.classic` | 名勝負 | 名局 |
| `motif.discovered` | 開き王手 | ディスカバードチェック |
| `motif.double` | 両王手 | ダブルチェック |
| `pz.notDrawn` | それでは引き分けになりません —— ステイルメイトか連続王手を考えましょう | それでは引き分けになりません —— ステイルメイトか永久チェックを考えましょう |
| `lmTip.philidor` | フィリドール・ポジション：ルークを3列目に置き，ポーンが進んだら後ろから王手を続けます | フィリドール・ポジション：ルークを3列目に置き、ポーンが進んだら後ろからチェックを続けます |
| `lmTip.stalemate` | 相手の王に逃げ場を1つ残すか，王手をかけましょう —— すべての手を奪うとステイルメイトです | 相手のキングに逃げ場を1つ残すか、チェックをかけましょう —— すべての手を奪うとステイルメイトです |
| `lmTip.method` | 手順どおりに：相手のキングを端へ追い，自分のキングを近づけ，最後に詰ませます | 手順どおりに：相手のキングを端へ追い、自分のキングを近づけ、最後に詰ませます |
| `W.ja.perp` | {1} で相手に永久王手を許した | {1} で相手に永久チェックを許した |
| `W.ja.rForce` | 指す前に見る：相手の王手と駒取りをすべて | 指す前に見る：相手のチェックと駒取りをすべて |
| `W.ja.rMiss` | まず王手から見る | まずチェックから見る |
| `W.ja.rCastle` | キャスリング前に見る：王手でキングが追い出されないか | キャスリング前に見る：チェックでキングが追い出されないか |
| `ja.staleYou` | そちらのキングは王手されていないが、動かせる手がない。ステイルメイト。 | そちらのキングはチェックされていないが、動かせる手がない。ステイルメイト。 |
| `ja.staleMe` | こちらのキングは王手されていないが、動かせる手がない。ステイルメイト。 | こちらのキングはチェックされていないが、動かせる手がない。ステイルメイト。 |
| `pzt.skewer` | スキュアー | 串刺し |
| `tip.grp.tactic` | 両取り・ピン・串刺し・開き攻撃 —— 駒得になる一手 | フォーク・ピン・串刺し・ディスカバードアタック —— 駒得になる一手 |
| `hint.castle` | ヒント：キャスリングで王を守りましょう。もう一度押すと答え | ヒント：キャスリングでキングを守りましょう。もう一度押すと答え |
| `lm.nudge.check` | 相手の王にチェックをかける手を探しましょう | 相手のキングにチェックをかける手を探しましょう |
| `lm.nudge.mate` | 相手の王が逃げられないチェックメイトを探しましょう | 相手のキングが逃げられないチェックメイトを探しましょう |
| `lmTip.ownKing` | 駒得なのにメイトされたのは自玉が危険な位置にいたからです —— まず自玉の安全を確認しましょう | 駒得なのにメイトされたのは自分のキングが危険な位置にいたからです —— まずキングの安全を確認しましょう |
| `ja.kai.hello` | 上達、攻め好み：駒をあなたの王のほうへ寄せ続ける。 | 上達、攻め好み：駒をあなたのキングのほうへ寄せ続ける。 |
| `ja.sol.hello` | 中級、堅実派：レーティング {r}。早めに囲い、駒を交換して終盤へ向かう。 | 中級、堅実派：レーティング {r}。早めにキャスリングし、駒を交換して終盤へ向かう。 |
| `ja.pip.hello` | やさしい、スタイルなし：始めたばかりの人のように指し、こちらの駒取りをよく見落とす。 | やさしい、スタイルなし：始めたばかりの人のように指し、あなたの駒取りをよく見落とす。 |
| `ja.tomo.hello` | お気軽：数か月指している人のように指し、まだ駒を落とす。 | お気軽：数か月指している人のように指し、まだ駒をただで取られる。 |
| `ex.posOpenFile` | {0} が良く、ルークがポーンのない {1} 筋を押さえた | {0} が良く、ルークがポーンのない {1} ファイルを押さえた |
| `BARE.ja.ex.posOpenFile` | ルークがポーンのない {1} 筋を押さえます | ルークがポーンのない {1} ファイルを押さえます |
| `W.ja.learn` | この課を学ぶ | このレッスンを学ぶ |
| `act.lessonInfo` | この課の説明 | このレッスンの説明 |
| `lm.notYet` | {0}ので、このレッスンは「まだ」として、あとでもう一度出てくる | {0}ので、このレッスンは「未修了」とし、あとでもう一度出します |
| `lm.notYetTask` | 終わったけれど、{0} —— このレッスンにはまだ ✓ を付けない。「やり直す」で自力でもう一度、または次のレッスンへ | 終わりましたが、{0}ので、このレッスンにはまだ ✓ が付きません。「やり直す」で自力でもう一度、または次のレッスンへ |
| `rt.reply` | {0} のあと、相手には {1} がある。 | {0} のあと、相手には {1} があります。 |
| `rv.sum.side` | 分かれ目は {0}：{1}の勝率が {2}% から {3}% に下がった。 | 分かれ目は {0}：{1}の勝率が {2}% から {3}% に下がりました。 |
| `rv.sum.calm` | この対局には、勝率を大きく下げた手はなかった。 | この対局には、勝率を大きく下げた手はありませんでした。 |
| `rv.sum.resignAhead` | 投了したとき勝率はまだ {0}% あり、まだ指し続けられました。 | 投了したときの勝率は {0}% で、まだ指し続けられました。 |
| `rv.sum.turn` | {0}：{1} 手目まではあなたが優勢（勝率 {2}%）。その一手のあと、形勢はこちらに来た。 | {0}：{1} 手目まではあなたが優勢（勝率 {2}%）。その一手のあと、形勢はこちらに傾いた。 |
| `rv.sum.turnBack` | {0}：第 {1} 手で勝率が {2}% から {3}% に落ち、一度はこちらの局面になった——そこから取り返したね。 | {0}：第 {1} 手で勝率が {2}% から {3}% に落ち、一度はこちらが優勢になったが、そのあと取り返された。 |
| `rv.clockAmple` | この手は {0} 考え、時間も残っていた——時間ではなく考え方の問題 | この手に {0} 使い、時間も残っていました。原因は時間ではなく読みです |
| `rv.turningPointPlain` | 分岐点：第 {0} 手目、{1} の {2}、勝率が {3} ポイント下がった | 分岐点：{0} 手目、{1} の {2}、勝率が {3} ポイント下がった |
| `rt.ask` | もう一度：第 {0} 手目、{1}の最善手は？ | もう一度：{0} 手目、{1}の最善手は？ |
| `today.rFromPz` | 定級の暫定値です。1 局指すと対局で決まります | レベル判定の暫定値です。1 局指すと対局で決まります |
| `run.streak` | 連勝 | 連続正解 |
| `run.over.streak` | 連勝が途切れました | 連続正解が途切れました |
| `run.over.strikes` | ミスの上限です | ミスが上限に達しました |
| `pz.special` | 集中 | 特別練習 |
| `early.why.lean` | サンプルはまだ少数 · {0} 問がこれ | サンプルはまだ少数 · うち {0} 問が該当 |
| `daily.rest` | 残りも未着手もありません —— 自由練習か、そのまま 1 局どうぞ | 復習も未着手の練習もありません —— 自由練習か、そのまま 1 局どうぞ |
| `focus.opening` | 序盤：{0}、{1} 本のライン | 序盤：{0}、変化 {1} 本 |
| `opc.hangs` | この手は{0}をただで渡しています —— 相手に {1} があります | この手では{0}をただで取られます —— 相手に {1} があります |
| `opc.edgePawn` | 端のポーンは中央も取らず駒も出しません —— ここで手数を使わないこと | 端のポーンでは中央を取れず、駒も出ません —— ここに手数を使わないようにしましょう |
| `opc.sound` | 手自体は悪くありません —— ただこの定跡は別の道を行きます。まず定跡どおりに指しきりましょう | 手自体は悪くありません —— ただ、この定跡の手順とは違います。まず定跡どおりに指しきりましょう |
| `tip.coach` | 大きな悪手を待ったするよう警告します | 大悪手を指すと、待ったして考え直すよう促します |
| `ng.pvpSay` | 二人で一つの盤を、交互に指します。 | 一つの盤で、二人が交互に指します。 |
| `set.gameHint` | 相手・手番・持ち時間は「新しい対局」で選びます。次回も覚えています。 | 相手・手番・持ち時間は「新しい対局」で選びます。次回も引き継がれます。 |
| `keys.tab` | コントロール間のフォーカス移動（ブラウザ本来の動作。このアプリは奪いません） | コントロール間のフォーカス移動（ブラウザ本来の動作。このアプリでは変更しません） |
| `lib.tc.classical` | 長考 | クラシカル |
| `lib.empty` | よそで指した対局を取り込み、二十局振り返ると診断が出ます。 | よそで指した対局を取り込み、20 局振り返ると診断が出ます。 |
| `diff.groupEngine` | エンジン強度 | エンジンの強さ |
| `side.volume` | ボリューム | 音量 |
| `msg.export.doneAtN` | 書き出し先： {0} | 書き出し先：{0} |
| `lib.claimAsk` | 「{0}」は {2} 局中 {1} 局に登場します。あなたですか？ 確定すると、これらの対局をあなたの対局として数え、以後の取り込みでは聞きません。 | 「{0}」は {2} 局中 {1} 局に登場します。あなたですか？確定すると、これらの対局をあなたの対局として数え、以後の取り込みでは聞きません。 |
| `lib.deepWorking` | {0} を精密に振り返り中 …… {1} | {0} を精密に振り返り中… {1} |
| `pz.smart.done` | 全問クリア \u2014 おすすめできる問題がありません | 全問クリア。おすすめできる問題はありません |
| `study.ofNoNote` | {0} 手目 · {1} （この手に注釈はありません） | {0} 手目 · {1}（この手に注釈はありません） |
| `tip.replay.prev` | 前の手 （←） | 前の手（←） |
| `tip.replay.next` | 次の手 （→） | 次の手（→） |
| `tip.puzzle.next` | 次の一問：まず復習、それからあなた向けの一問 （N） | 次の一問：まず復習、それからあなた向けの一問（N） |
| `tip.panel.toggle` | サイドパネル （P） | サイドパネル（P） |
| `tip.promote.q` | クイーンに昇格 （Q） | クイーンに昇格（Q） |
| `tip.promote.b` | ビショップに昇格 （B） | ビショップに昇格（B） |
| `tip.promote.r` | ルークに昇格 （R） | ルークに昇格（R） |
| `tip.promote.n` | ナイトに昇格 （N） | ナイトに昇格（N） |
| `tip.replay.start` | 開始局面 （Home） | 開始局面（Home） |
| `tip.hint` | エンジンのヒント （H） | エンジンのヒント（H） |
| `tip.undo` | 待った （Z） | 待った（Z） |
| `tip.newGame` | 新しい対局 （N） | 新しい対局（N） |
| `tip.puzzle.answer` | この手の正解を示します （H） | この手の正解を示します（H） |
| `tip.puzzle.hint` | この手で動かす駒を示します。不正解にはなりません （H） | この手で動かす駒を示します。不正解にはなりません（H） |
| `tip.replay.end` | 終局 （End） | 終局（End） |
| `tip.lesson.restart` | この課題をやり直す （R） | この課題をやり直す（R） |
| `tip.puzzle.retry` | この問題をやり直す （R） | この問題をやり直す（R） |
