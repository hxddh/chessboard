/**
 * 对手的面孔：剪影侧脸（37.0）。
 *
 * Since 11.0 each opponent had a face, a round head with two dots for eyes —
 * a sticker beside a board drawn with care. Now they are cameos: a profile
 * turned towards the board, cut from a few flat tones on a muted ground, one
 * light and no outline, told apart by the line of the brow and the nose, the
 * hair and what they wear. Drawn here from a line of parameters rather than
 * shipped as twenty files, so they stay one family. The one that is not a
 * person — Stockfish with a rung of one's own — is a fish.
 *
 * In chunk-opponents.js with the personas they belong to: the first paint
 * draws none (portrait-slot.js holds their places).
 * @module portraits
 */
/** Each ground: a muted tone, and the darker one the clothes are cut from. */
const GROUND = {clay:["#9f6f5b","#654032"],moss:["#778063","#434b37"],slate:["#6b7b87","#3a454d"],plum:["#816a7b","#4b3947"],ochre:["#ab8c5a","#6a522c"],pine:["#57766c","#2f473f"],ink:["#5b5853","#2f2c29"],rose:["#aa847e","#6b4d48"]};
/** The two paper tones a face is cut from: lit, and in its own shadow. */
const IV = "#f4ead9", IV2 = "#e2d2b9";
/** The profile, facing the board: nose `n`, chin `c`, brow `b`, how young (rounder) `y`. */
const face=({n=0,c=0,b=0,y=0}={})=>`M78 46 C71 52 ${68-b} 62 ${67-b} 72 C${66.5-b} 77 ${69-y} 80 ${68.5} 84 C66 91 ${59-n} 97 ${56-n} 102 C${54.5-n} 105.5 ${59-n*.5} 107.5 64 108 C64 110.5 61.8 112 61.8 114.2 C61.8 116 63.4 116.8 64.4 117.4 C63.200 118.3 62.3 119.8 62.6 121.8 C63 124.4 65.8 125.4 65.6 128.4 C65 131 ${62-c} 133 ${62.5-c} 138 C${63-c} 145 ${70} ${149-y*2} 79 ${148.5-y*2} C85 148 90 147 93 149 C94.5 157 93 166 88 172 C80 178 70 188 66 200 L186 200 C180 182 164 176 146 170 C137 165 135 154 137 142 C147 128 152 108 150 86 C147 56 128 38 106 38 C94 38 85 41 78 46 Z`;
const EAR=`<path d="M108 92c6-5 13-1 12 7-1 7-6 12-10 10-3-2-1-6-3-9z" fill="${IV2}"/><path d="M112 95c3-1 5 1 4 5" fill="none" stroke="#000" stroke-opacity=".18" stroke-width="1.6"/>`;
const EYE=`<path d="M74.5 85.5c3 -2.6 7 -2.4 9.5 0" fill="none" stroke="#3a2c22" stroke-opacity=".62" stroke-width="2.1" stroke-linecap="round"/>`;
/** Hair, by cut. */
const HAIR = {
 crop:"M74 60C74 40 92 27 112 29 C140 31 157 54 154 86 C153 104 149 116 142 126 C137 120 135 110 128 106 C122 102 121 96 122 90 C116 90 110 88 108 78 C104 66 96 60 86 60 C81 60 77 61 74 64Z",
 quiff:"M69 62C58 48 64 28 84 27 C92 18 118 18 134 30 C152 42 158 66 154 90 C152 104 148 114 142 122 C137 116 136 108 128 104 C122 101 121 95 122 89 C115 88 111 82 110 74 C98 72 80 72 69 62Z",
 curls:"M72 64C62 60 62 46 71 43 C69 33 80 25 89 30 C93 20 109 18 115 27 C124 19 140 25 140 36 C151 36 158 48 152 57 C162 64 161 79 153 84 C160 93 156 106 147 108 C148 118 141 125 135 121 C131 112 130 106 124 104 C120 100 120 95 121 89 C112 89 110 80 109 73 C101 76 94 73 92 67 C85 72 76 70 72 64Z",
 afro:"M72 66C54 58 56 34 72 30 C78 12 104 8 118 15 C142 14 162 34 160 54 C174 68 172 94 158 104 C156 120 144 130 134 128 C132 116 131 108 124 104 C120 100 120 94 121 88 C112 87 110 80 109 72 C97 74 82 74 72 66Z",
 long:"M74 62C72 38 94 24 116 28 C146 32 160 58 158 92 C157 122 166 140 172 162 C158 176 138 176 124 166 C132 148 132 128 126 110 C121 106 120 98 121 90 C113 90 110 80 107 70 C98 62 86 60 74 62Z",
 wave:"M70 66C64 44 82 24 108 25 C142 26 162 50 158 84 C157 98 166 104 163 118 C170 130 162 146 150 148 C138 152 130 142 131 130 C124 124 128 114 124 106 C119 100 120 94 121 88 C108 88 108 78 104 66 C92 72 78 74 70 66Z",
 bun:"M74 62C74 40 92 28 114 30 C140 32 154 54 152 82 C151 96 146 108 139 114 C134 108 128 106 124 102 C120 98 121 92 121 88 C113 86 111 78 107 68 C98 60 86 58 74 62Z M136 44C134 28 148 18 160 24 C173 30 172 50 158 54 C149 56 138 54 136 44Z",
 topknot:"M74 62C74 42 92 32 112 33 C138 35 154 56 152 84 C151 98 146 110 139 116 C134 110 128 106 124 102 C120 98 121 92 121 88 C113 86 111 78 107 68 C98 60 86 58 74 62Z M100 34C92 20 102 6 116 7 C130 8 136 24 126 35 C118 40 106 40 100 34Z",
 bob:"M71 70C66 42 88 25 114 27 C146 30 162 58 158 94 C157 112 154 126 146 136 C132 140 118 136 110 128 C116 116 114 106 110 98 C106 88 108 78 104 68 C94 74 80 76 71 70Z",
 braid:"M74 62C74 40 92 27 114 29 C142 31 156 56 153 86 C153 100 157 108 158 120 C164 130 158 138 160 146 C166 156 158 164 160 172 C158 182 148 186 146 178 C142 170 150 164 145 156 C139 148 148 140 142 132 C136 124 130 110 124 103 C120 98 121 92 121 88 C113 86 111 78 107 68 C98 60 86 58 74 62Z",
 fringe:"M150 88C151 104 147 118 140 128 C136 120 134 112 128 107 C123 104 121 97 122 90 C125 82 131 76 140 72 C146 74 149 80 150 88Z",
 part:"M70 68C66 44 84 27 110 28 C140 29 157 54 154 86 C153 102 149 114 142 122 C137 116 135 110 128 105 C122 101 121 95 122 89 C116 86 114 80 114 72 C102 76 84 78 70 68Z",
};
const beard=(full)=>full?"M121 98C120 112 112 122 98 124 C88 124 80 121 74 117 C70 113 64 113 61 116 C64 117 65 118 64 119 C60 122 61 126 63 130 C58 142 62 160 78 162 C98 164 118 150 124 128 C126 116 125 106 121 98Z":"M122 100C121 116 110 128 94 131 C82 132 72 130 65 129 C62 133 61 138 62 142 C65 151 78 153 90 150 C108 146 122 130 125 112Z";
const MO="M57 110C64 106.5 74 108.5 80 115 C72 117 62 116 57 113Z";
const cloth={
 crew:"M96 158C104 168 124 170 138 162 C142 168 160 174 170 180 C178 186 184 192 186 200 L46 200C52 188 64 181 78 177 C86 174 92 168 96 158Z",
 roll:"M90 148C104 158 124 156 138 144 C140 154 141 162 148 170 C166 176 180 184 186 200 L46 200C54 184 70 180 82 174 C90 170 92 158 90 148Z",
 lapel:"M94 162C100 176 108 186 112 200 L46 200C54 186 66 180 80 175 C88 172 92 168 94 162Z M140 158C132 172 122 186 116 200 L186 200C180 182 164 176 148 170Z",
 scarf:"M86 152C102 162 124 160 142 148 C150 154 150 166 144 172 C126 182 102 182 86 176 C78 170 80 158 86 152Z M100 178L118 180 L112 200 L94 200Z",
};
const CAP=`<path d="M70 64C70 40 90 26 114 28 C140 30 156 48 154 72 C130 64 100 60 70 64Z" fill="@c"/><path d="M78 57C60 58 44 63 38 70 C50 73 68 70 84 66Z" fill="@c"/>`;
const FEDORA=`<path d="M44 66C70 74 130 72 170 58 C166 52 158 52 152 52 C150 34 138 18 120 24 C108 16 88 20 84 34 C80 44 80 50 78 58 C64 62 52 62 44 66Z" fill="@c"/><path d="M79 54C104 60 132 56 152 47 L152.500 53C134 63 104 67 77 61Z" fill="@d"/>`;
const GL=`<g fill="none" stroke="#33271f" stroke-width="2.6"><path d="M66 82C64 94 68 99 76 99 C85 99 87 92 86 83Z" fill="#fff" fill-opacity=".28"/><path d="M86 86L113 91"/></g>`;
/**
 * The cast: ground, face, hair, its tone, clothes, and the extras — glasses
 * `g`, earring `e`, moustache `m`, beard `b`, full beard `B`, cap `c`, hat `f`.
 */
const CAST = {
 pip:["ochre",{n:-3,c:-2,y:2},"curls","#8a5423","crew",""],tomo:["moss",{n:-2,y:1},"quiff","#2f2a22","crew",""],lina:["plum",{n:-1,y:1},"long","#8e4a2a","crew","e"],kai:["rose",{b:1},"quiff","#33231d","roll",""],
 ada:["pine",{},"topknot","#22302b","roll","g"],remy:["slate",{n:3,c:1},"part","#47382e","lapel","m"],ben:["clay",{n:-2,y:1},"fringe","#5a3322","crew","c"],nico:["moss",{n:2},"curls","#3a2f20","lapel",""],
 vera:["rose",{n:1},"wave","#5e2320","lapel","e"],sol:["ochre",{n:-1,b:1},"afro","#33261a","crew","e"],leo:["slate",{c:1},"quiff","#a8763a","roll","b"],ivy:["pine",{},"bun","#1f2b27","scarf",""],
 max:["ink",{n:2,b:1},"crop","#26211d","lapel","g"],iris:["slate",{n:1},"bob","#d9d4cb","roll","g"],otto:["clay",{n:4,b:1},"fringe","#cfc3b4","lapel","gB"],hugo:["pine",{n:2,b:2,c:1},"crop","#8b8a80","roll","b"],
 zoe:["plum",{n:-1},"braid","#2d2029","lapel","e"],lars:["moss",{b:2,c:2},"part","#b98b4a","scarf","B"],nora:["ink",{n:2},"bun","#a7a096","scarf","g"],kit:["ochre",{n:1},"fringe","#3e2c1a","lapel","f"],
};
function cameo(id){
 if(id==="fish")return `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg"><rect width="200" height="200" fill="#3b4a55"/><path d="M30 104C52 70 98 60 134 82 C146 89 153 92 160 84 L178 66C174 88 174 116 180 138 L160 122C152 114 146 118 134 126 C98 146 54 138 30 104Z" fill="${IV}"/><path d="M88 68C98 52 118 50 128 58 L122 76C110 70 98 67 88 68Z M96 138C102 152 116 156 126 150 L120 132Z" fill="#9fb0b8"/><path d="M66 82C74 95 74 113 66 126" fill="none" stroke="#9fb0b8" stroke-width="4" stroke-linecap="round"/><circle cx="51" cy="98" r="4" fill="#25313a"/><g fill="none" stroke="#c9bfae" stroke-width="2.600" stroke-linecap="round"><path d="M88 92c6 7 6 17 0 24M106 88c7 9 7 23 0 32M124 92c5 7 5 17 0 24"/></g></svg>`;
 const [g,f,h,hc,cl,x]=CAST[id],[bg,dk]=GROUND[g];
 let s=`<rect width="200" height="200" fill="${bg}"/><path d="${face(f)}" fill="${IV}"/><path d="M93 149C104 146 114 138 121 126 C120 142 112 154 94 164Z" fill="${IV2}"/>`;
 if(x.includes("b"))s+=`<path d="${beard(false)}" fill="${hc}"/>`; if(x.includes("B"))s+=`<path d="${beard(true)}" fill="${hc}"/>`;
 s+=EAR+EYE; if(x.includes("m"))s+=`<path d="${MO}" fill="${hc}"/>`;
 s+=`<path d="${HAIR[h]}" fill="${hc}"/>`;
 if(x.includes("c"))s+=CAP.replaceAll("@c",dk); if(x.includes("f"))s+=FEDORA.replaceAll("@c","#5a3d1c").replaceAll("@d",IV2);
 if(x.includes("g"))s+=GL; if(x.includes("e"))s+=`<circle cx="112" cy="116" r="3.4" fill="#d9ae5c"/>`;
 if(cl==="scarf")s+=`<path d="${cloth.crew}" fill="${dk}"/><path d="${cloth.scarf}" fill="${IV2}"/><path d="M88 163C104 172 124 171 143 161" fill="none" stroke="#000" stroke-opacity=".14" stroke-width="2.4" stroke-linecap="round"/>`;else s+=`<path d="${cloth[cl]}" fill="${dk}"/>`;
 return `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg">${s}</svg>`;
}

/** The SVG markup of `id`'s portrait (any id that is not a face is the fish). */
export function portraitSvg(id) {
  return cameo(CAST[id] ? id : "fish").replace("<svg ", '<svg aria-hidden="true" focusable="false" ');
}

export const ChessPortraits = { CAST, portraitSvg };
