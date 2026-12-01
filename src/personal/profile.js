'use strict';
/* Perfil de escrita do dono: estatísticas contínuas (a cada mensagem) + um "estudo" periódico feito pelo modelo.
 * Serve para a Lucita se adaptar: quanto esperar antes de responder, tamanho das respostas, gírias, emoji, ritmo. */

const fs = require('fs');
const path = require('path');
const { clip, stripReasoning } = require('../shared/lib');

const SLANG = new Set(['vc', 'pq', 'tb', 'tbm', 'blz', 'pfv', 'msm', 'mano', 'mn', 'né', 'tá', 'vlw', 'flw', 'pra', 'tô', 'bora', 'putz']);

function createProfile({ dir, log = () => {}, ask, timeScale = 1 }) {
  const FILE = path.join(dir, 'profile.json');
  const base = {
    n: 0, chars: 0, words: 0, burst: 0, gap: 3000, followUp: 0, q: 0, lower: 0, nopunct: 0, emoji: 0,
    slang: {}, hours: Array(24).fill(0), studies: '', studiedAt: 0, sinceStudy: 0
  };
  let S = base;
  try { S = Object.assign({}, base, JSON.parse(fs.readFileSync(FILE, 'utf8'))); } catch { /* primeira vez */ }
  if (!Array.isArray(S.hours) || S.hours.length !== 24) S.hours = Array(24).fill(0);

  let dirty = 0;
  const save = () => {
    try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(S)); fs.renameSync(`${FILE}.tmp`, FILE); dirty = 0; }
    catch (e) { log('[perfil] não salvei:', e.message); }
  };
  // média móvel: no começo é média simples; depois dá mais peso ao comportamento recente
  const ema = (k, x) => { S[k] = S.n <= 25 ? S[k] + (x - S[k]) / S.n : S[k] + (x - S[k]) * 0.08; };

  function observe(raw, { prevGap = null, sinceBot = null, hour = null } = {}) {
    const t = String(raw).trim();
    if (!t) return;
    S.n++; S.sinceStudy++;
    const words = t.split(/\s+/).filter(Boolean);
    ema('chars', Math.min(t.length, 500)); ema('words', Math.min(words.length, 100));
    ema('q', /\?/.test(t) ? 1 : 0);
    ema('lower', /^[a-zà-ú]/.test(t) ? 1 : 0);
    ema('nopunct', /[.!?…]$/.test(t) ? 0 : 1);
    ema('emoji', /\p{Extended_Pictographic}/u.test(t) ? 1 : 0);
    const burst = prevGap != null && prevGap < 10000;
    ema('burst', burst ? 1 : 0);
    if (burst) S.gap += (prevGap - S.gap) * 0.15;
    if (sinceBot != null) ema('followUp', sinceBot < 12000 ? 1 : 0);
    const low = t.toLowerCase();
    if (/k{3,}/.test(low)) S.slang.kkk = (S.slang.kkk || 0) + 1;
    for (const w of low.match(/[a-zà-ú]+/g) || []) if (SLANG.has(w)) S.slang[w] = (S.slang[w] || 0) + 1;
    if (hour != null && hour >= 0 && hour < 24) S.hours[hour]++;
    if (++dirty >= 10) save();
  }

  function waitMs() {
    if (S.n < 8) return 2600;
    let w = S.burst > 0.15 ? S.gap * 1.6 + 900 : 2200;
    if (S.burst > 0.4) w += 700;
    return Math.round(Math.min(7000, Math.max(1800, w)));
  }

  const topSlang = () => Object.entries(S.slang).filter(([, c]) => c >= 3).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([w]) => w);

  function styleHints() {
    const L = [];
    if (S.n >= 5) {
      const w = Math.round(S.words);
      if (S.words < 6) L.push(`escreve curtinho (em média ${w} palavras): responda curto, 1 ou 2 balões de poucas palavras`);
      else if (S.words < 18) L.push(`escreve mensagens médias (em média ${w} palavras): responda em 1 a 3 balões curtos`);
      else L.push(`escreve mensagens longas (em média ${w} palavras): pode se estender um pouco mais, ainda em balões`);
      if (S.burst > 0.3) L.push('costuma mandar uma ideia em várias mensagens seguidas');
      if (S.followUp > 0.2) L.push('costuma completar o raciocínio logo depois da sua resposta');
      if (S.lower > 0.6 && S.nopunct > 0.6) L.push('escreve em minúsculas e quase sem pontuação: tom bem informal, acompanhe sem formalidade');
      L.push(S.emoji > 0.15 ? 'usa emoji com frequência' : 'quase não usa emoji: evite emoji');
      const sl = topSlang();
      if (sl.length) L.push(`costuma usar: ${sl.join(', ')}`);
      if (S.q > 0.4) L.push('faz muitas perguntas: vá direto à resposta');
    }
    if (S.studies) L.push(`observações do seu estudo sobre ele:\n${S.studies}`);
    return L.length ? 'COMO O DONO ESCREVE (aprendido por observação; adapte-se sem comentar isso):\n- ' + L.join('\n- ') : '';
  }

  const dueStudy = () => !!ask && S.sinceStudy >= 40 && Date.now() - S.studiedAt > 3 * 3600000;

  async function study(texts) {
    S.studiedAt = Date.now(); save();                 // marca antes: se falhar, só tenta de novo daqui a horas
    const list = texts.filter(Boolean).slice(-40).map((t, i) => `${i + 1}. ${clip(t.replace(/\s+/g, ' '), 220)}`).join('\n');
    if (list.length < 200) return;
    const raw = await ask([
      { role: 'system', content: 'Você analisa SÓ o jeito de escrever e conversar de uma pessoa, a partir de mensagens dela, para que uma assistente se adapte. ' +
        'Responda com no máximo 5 tópicos curtos, um por linha começando com "- ", em português, escritos como orientação para a assistente (tom, tamanho, expressões, ritmo, como costuma pedir as coisas). ' +
        'Nada sobre dados pessoais ou sensíveis, nada inventado, sem introdução nem conclusão.' },
      { role: 'user', content: `Mensagens da pessoa, da mais antiga para a mais nova:\n${list}` }
    ]);
    const out = stripReasoning(raw).split('\n').map(l => l.trim()).filter(l => /^[-•*]/.test(l)).slice(0, 5).map(l => '- ' + l.replace(/^[-•*]\s*/, '')).join('\n');
    if (out) { S.studies = clip(out, 700); S.sinceStudy = 0; save(); }
  }

  const peak = () => { const m = Math.max(...S.hours); return m >= 10 ? S.hours.indexOf(m) : -1; };

  const brief = () => `${S.n} mensagens observadas • espero ${(waitMs() / 1000).toFixed(1)}s por mais mensagens antes de responder`;

  function text() {
    if (S.n < 3) return 'Ainda estou te conhecendo: preciso de mais algumas mensagens para tirar conclusões.';
    const pct = x => `${Math.round(x * 100)}%`;
    const L = [
      `**O que aprendi sobre como você escreve** (${S.n} mensagens)`,
      `• Tamanho médio: ${Math.round(S.words)} palavras por mensagem`,
      `• Manda várias mensagens seguidas: ${pct(S.burst)} das vezes (intervalo típico ${(S.gap / 1000).toFixed(1)}s)`,
      `• Escreve de novo logo depois da minha resposta: ${pct(S.followUp)}`,
      `• Perguntas: ${pct(S.q)} • emoji: ${pct(S.emoji)} • começa em minúscula: ${pct(S.lower)} • sem pontuação final: ${pct(S.nopunct)}`
    ];
    const sl = topSlang(); if (sl.length) L.push(`• Expressões frequentes: ${sl.join(', ')}`);
    if (peak() >= 0) L.push(`• Horário em que mais conversamos: por volta das ${String(peak()).padStart(2, '0')}h`);
    L.push(`• Espera antes de responder: ${(waitMs() / 1000).toFixed(1)}s`);
    if (S.studies) L.push(`\n**Estudo mais recente:**\n${S.studies}`);
    return L.join('\n');
  }

  return { observe, waitMs, styleHints, dueStudy, study, brief, text, save, scale: timeScale };
}

module.exports = { createProfile };
