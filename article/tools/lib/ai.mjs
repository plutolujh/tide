// 文章页 AI 助手 —— 顶栏「AI」按钮打开的右侧对话抽屉。
//
// 仅在文章页提供（列表页不带）。
// 前端只传当前文章 slug、用户问题和最近几轮对话给 POST /api/ai/ask，
// 文章正文由服务端自己从磁盘读，密钥也只留在服务端。

export const AI_BUTTON = `<button class="tide-ai-btn" type="button" data-ai-toggle aria-expanded="false" aria-controls="tide-ai">AI</button>`;

export const AI_PANEL = `<div class="tide-ai" id="tide-ai" hidden>
  <div class="tide-ai-panel" role="dialog" aria-label="文章 AI 助手">
    <div class="tide-ai-head">
      <span class="tide-ai-title">AI 助手 · 基于本文</span>
      <div class="tide-ai-head-actions">
        <button class="tide-ai-clear" type="button" data-ai-clear hidden>清空</button>
        <button class="tide-ai-close" type="button" data-ai-close aria-label="关闭 AI 助手">×</button>
      </div>
    </div>
    <div class="tide-ai-body" data-ai-body role="log" aria-live="polite">
      <div class="tide-ai-empty" data-ai-empty>
        <p class="tide-ai-intro">基于当前文章内容回答你的问题。可以直接点下面的快捷指令，或输入任何问题：</p>
        <div class="tide-ai-quick">
          <button type="button" data-ai-prompt="请用简洁的中文总结这篇文章的核心内容，分成 3-5 个要点。">总结本文</button>
          <button type="button" data-ai-prompt="这篇文章最核心的观点或结论是什么？">核心观点</button>
          <button type="button" data-ai-prompt="读完这篇文章，有哪些可以直接落地的做法或建议？">行动建议</button>
        </div>
      </div>
    </div>
    <form class="tide-ai-form" data-ai-form>
      <textarea class="tide-ai-input" data-ai-input rows="1" maxlength="500" placeholder="针对本文提问…（Enter 发送）" aria-label="输入问题"></textarea>
      <button class="tide-ai-send" type="submit" data-ai-send>发送</button>
    </form>
  </div>
</div>`;

export const AI_STYLE = `<style id="tide-ai-style">
.tide-ai-btn {
  background: none;
  border: 1px solid var(--border);
  border-radius: 3px;
  color: var(--text-tertiary);
  cursor: pointer;
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.16em;
  padding: 4px 10px;
  transition: color var(--transition-fast), border-color var(--transition-fast);
}
.tide-ai-btn:hover,
.tide-ai-btn[aria-expanded="true"] {
  color: var(--accent);
  border-color: var(--accent);
}

.tide-ai {
  position: fixed;
  inset: 0;
  z-index: 95;
  background: rgba(0, 0, 0, 0.45);
}
.tide-ai[hidden] { display: none; }

.tide-ai-panel {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  width: min(420px, 92vw);
  display: flex;
  flex-direction: column;
  background: var(--bg-primary);
  border-left: 1px solid var(--border);
  box-shadow: -14px 0 44px rgba(0, 0, 0, 0.35);
}

.tide-ai-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 14px 12px;
  border-bottom: 1px solid var(--border);
}
.tide-ai-title {
  color: var(--text-tertiary);
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.16em;
  text-transform: uppercase;
}
.tide-ai-head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.tide-ai-clear {
  background: none;
  border: 1px solid var(--border);
  border-radius: 3px;
  color: var(--text-tertiary);
  cursor: pointer;
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.1em;
  padding: 3px 8px;
}
.tide-ai-clear:hover { color: var(--accent); border-color: var(--accent); }
.tide-ai-clear[hidden] { display: none; }
.tide-ai-close {
  background: none;
  border: 0;
  color: var(--text-tertiary);
  cursor: pointer;
  font-size: 20px;
  line-height: 1;
  padding: 4px 8px;
}
.tide-ai-close:hover { color: var(--accent); }

.tide-ai-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 16px 14px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.tide-ai-empty[hidden] { display: none; }
.tide-ai-intro {
  margin: 0 0 14px;
  color: var(--text-secondary);
  font-size: 14px;
  line-height: 1.7;
}
.tide-ai-quick {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.tide-ai-quick button {
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: 4px;
  color: var(--text-secondary);
  cursor: pointer;
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.08em;
  padding: 6px 12px;
  transition: color var(--transition-fast), border-color var(--transition-fast), background var(--transition-fast);
}
.tide-ai-quick button:hover {
  color: var(--accent);
  border-color: var(--accent);
  background: var(--accent-dim);
}

.tide-ai-msg {
  max-width: 92%;
  padding: 10px 13px;
  border-radius: 6px;
  font-size: 14px;
  line-height: 1.7;
  word-break: break-word;
}
.tide-ai-msg.is-user {
  align-self: flex-end;
  background: var(--accent-dim);
  border: 1px solid var(--border);
  color: var(--text-primary);
}
.tide-ai-msg.is-model {
  align-self: flex-start;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  color: var(--text-primary);
}
.tide-ai-msg.is-error {
  align-self: flex-start;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  color: var(--text-tertiary);
  font-family: var(--font-mono);
  font-size: 12px;
}
.tide-ai-msg p { margin: 0 0 8px; }
.tide-ai-msg p:last-child { margin-bottom: 0; }
.tide-ai-msg ul { margin: 4px 0 8px 18px; padding: 0; }
.tide-ai-msg ul:last-child { margin-bottom: 0; }
.tide-ai-msg li { margin-bottom: 4px; }
.tide-ai-msg code {
  font-family: var(--font-mono);
  font-size: 12px;
  padding: 1px 4px;
  border-radius: 3px;
  background: var(--bg-primary);
}

.tide-ai-form {
  display: flex;
  gap: 8px;
  align-items: flex-end;
  padding: 12px 14px calc(12px + env(safe-area-inset-bottom, 0px));
  border-top: 1px solid var(--border);
  background: var(--bg-primary);
}
.tide-ai-input {
  flex: 1;
  min-height: 36px;
  max-height: 120px;
  resize: none;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--bg-secondary);
  color: var(--text-primary);
  font-family: inherit;
  font-size: 14px;
  line-height: 1.4;
}
.tide-ai-input:focus { outline: none; border-color: var(--accent); }
.tide-ai-send {
  flex: none;
  background: none;
  border: 1px solid var(--border);
  border-radius: 4px;
  color: var(--text-secondary);
  cursor: pointer;
  font-family: var(--font-mono);
  font-size: 11px;
  letter-spacing: 0.12em;
  padding: 9px 14px;
  transition: color var(--transition-fast), border-color var(--transition-fast);
}
.tide-ai-send:hover:not(:disabled) { color: var(--accent); border-color: var(--accent); }
.tide-ai-send:disabled { opacity: 0.45; cursor: not-allowed; }

@media (max-width: 520px) {
  .tide-ai-panel { width: 100vw; }
}
@media (max-width: 1099px) {
  .tide-ai-btn {
    min-height: 44px;
    min-width: 44px;
    padding: 10px 16px;
  }
}
</style>`;

export const AI_SCRIPT = `<script>(function () {
  var btn = document.querySelector('[data-ai-toggle]');
  var box = document.getElementById('tide-ai');
  if (!btn || !box) return;
  var body = box.querySelector('[data-ai-body]');
  var empty = box.querySelector('[data-ai-empty]');
  var form = box.querySelector('[data-ai-form]');
  var input = box.querySelector('[data-ai-input]');
  var sendBtn = box.querySelector('[data-ai-send]');
  var clearBtn = box.querySelector('[data-ai-clear]');
  var closeBtn = box.querySelector('[data-ai-close]');

  var history = [];
  var busy = false;

  function esc(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatInline(s) {
    return esc(s)
      .replace(/\`([^\`]+)\`/g, '<code>$1</code>')
      .replace(/\\*\\*([^*]+)\\*\\*/g, '<strong>$1</strong>');
  }

  // 模型偶尔会吐 LaTeX（$\\rightarrow$ 之类），面板不渲染公式 —— 换成 Unicode 符号。
  var LATEX = {
    rightarrow: '→', to: '→', longrightarrow: '→', Rightarrow: '⇒', implies: '⇒',
    leftarrow: '←', Leftarrow: '⇐', leftrightarrow: '↔', Leftrightarrow: '⇔',
    times: '×', cdot: '·', le: '≤', leq: '≤', ge: '≥', geq: '≥',
    neq: '≠', ne: '≠', approx: '≈', infty: '∞', pm: '±'
  };
  function fixLatex(s) {
    return String(s || '')
      .replace(/\\$\\s*\\\\([A-Za-z]+)\\s*\\$/g, function (m, n) { return LATEX[n] || m; })
      .replace(/\\\\([A-Za-z]+)\\b/g, function (m, n) { return LATEX[n] || m; });
  }

  function renderReply(text) {
    var lines = fixLatex(text).replace(/\\r/g, '').split('\\n');
    var html = [];
    var inList = false;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) {
        if (inList) { html.push('</ul>'); inList = false; }
        continue;
      }
      var m = line.match(/^(?:[-*•]|\\d+\\.)\\s+(.*)$/);
      if (m) {
        if (!inList) { html.push('<ul>'); inList = true; }
        html.push('<li>' + formatInline(m[1]) + '</li>');
      } else {
        if (inList) { html.push('</ul>'); inList = false; }
        html.push('<p>' + formatInline(line) + '</p>');
      }
    }
    if (inList) html.push('</ul>');
    return html.join('');
  }

  function appendMsg(kind, text) {
    if (empty) empty.hidden = true;
    if (clearBtn) clearBtn.hidden = false;
    var el = document.createElement('div');
    el.className = 'tide-ai-msg is-' + kind;
    if (kind === 'model') el.innerHTML = renderReply(text);
    else el.textContent = text;
    body.appendChild(el);
    body.scrollTop = body.scrollHeight;
    return el;
  }

  function open() {
    box.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    setTimeout(function () { if (input) input.focus(); }, 20);
  }
  function close() {
    box.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    btn.focus();
  }

  function setBusy(v) {
    busy = v;
    if (sendBtn) sendBtn.disabled = v;
    if (input) input.disabled = v;
  }

  async function ask(question) {
    var q = String(question || '').trim();
    if (!q || busy) return;
    var slug = document.body.getAttribute('data-slug') || '';
    if (!slug) return;

    appendMsg('user', q);
    var pending = appendMsg('error', '正在思考…');
    setBusy(true);

    try {
      var res = await fetch('/api/ai/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: slug, question: q, history: history.slice(-6) }),
      });
      var data = await res.json().catch(function () { return {}; });
      if (!res.ok || !data.answer) {
        pending.textContent = data.error || '暂时无法回答，请稍后再试。';
      } else {
        pending.className = 'tide-ai-msg is-model';
        pending.innerHTML = renderReply(data.answer);
        history.push({ role: 'user', text: q });
        history.push({ role: 'model', text: data.answer });
      }
    } catch (_) {
      pending.textContent = '网络请求失败，请检查网络后再试。';
    } finally {
      setBusy(false);
      body.scrollTop = body.scrollHeight;
      if (input) input.focus();
    }
  }

  btn.addEventListener('click', function () {
    if (box.hidden) open(); else close();
  });
  if (closeBtn) closeBtn.addEventListener('click', close);
  box.addEventListener('click', function (e) {
    if (e.target === box) close();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !box.hidden) close();
  });

  if (clearBtn) {
    clearBtn.addEventListener('click', function () {
      history = [];
      var msgs = body.querySelectorAll('.tide-ai-msg');
      for (var i = 0; i < msgs.length; i++) msgs[i].remove();
      if (empty) empty.hidden = false;
      clearBtn.hidden = true;
    });
  }

  var quicks = box.querySelectorAll('[data-ai-prompt]');
  for (var i = 0; i < quicks.length; i++) {
    quicks[i].addEventListener('click', function () {
      ask(this.getAttribute('data-ai-prompt'));
    });
  }

  if (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var q = input.value;
      input.value = '';
      ask(q);
    });
  }
  if (input) {
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        var q = input.value;
        input.value = '';
        ask(q);
      }
    });
  }
})();</script>`;
