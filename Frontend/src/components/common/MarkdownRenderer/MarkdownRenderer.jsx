import React, { useEffect, useMemo, useRef } from 'react';
import '../../instructor/courses/CourseManager/CourseModules/DedicatedEditor/DedicatedArticleEditor.css';

/**
 * Enhanced Markdown to HTML renderer shared between Instructor Preview and Learner Content Viewer.
 * Strictly adheres to rule: NO images allowed in article Markdown.
 * Any ![alt](url) syntax is sanitized and not rendered as an <img> tag.
 */
export const renderArticleMarkdownToHTML = (markdown = '') => {
  if (!markdown || typeof markdown !== 'string') return '';

  let html = markdown
    .replace(/\r\n/g, '\n')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  // Code blocks (```lang\n...```)
  html = html.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (match, lang, code) => {
    const cleanLang = lang.trim() || 'code';
    const cleanCode = code.trim();
    const encodedCode = encodeURIComponent(cleanCode);
    return `
      <div class="dae-codeblock-container">
        <div class="dae-codeblock-header">
          <span class="dae-codeblock-lang">${cleanLang}</span>
          <button type="button" class="dae-codeblock-copy-btn" data-code="${encodedCode}">
            Copy
          </button>
        </div>
        <pre class="dae-codeblock-body"><code>${cleanCode}</code></pre>
      </div>
    `;
  });

  // Inline code (`code`)
  html = html.replace(/`([^`]+)`/g, '<code class="dae-inline-code">$1</code>');

  // Headings (H1 - H6)
  html = html.replace(/^###### (.*$)/gim, '<h6 class="dae-h3">$1</h6>');
  html = html.replace(/^##### (.*$)/gim, '<h5 class="dae-h3">$1</h5>');
  html = html.replace(/^#### (.*$)/gim, '<h4 class="dae-h3">$1</h4>');
  html = html.replace(/^### (.*$)/gim, '<h3 class="dae-h3">$1</h3>');
  html = html.replace(/^## (.*$)/gim, '<h2 class="dae-h2">$1</h2>');
  html = html.replace(/^# (.*$)/gim, '<h1 class="dae-h1">$1</h1>');

  // Blockquotes
  html = html.replace(/^&gt;\s?(.*$)/gim, '<blockquote class="dae-blockquote">$1</blockquote>');

  // Bold, Italic, Underline, Strikethrough
  html = html.replace(/\*\*\*(.*?)\*\*\*/g, '<strong><em>$1</em></strong>');
  html = html.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\*(.*?)\*/g, '<em>$1</em>');
  html = html.replace(/~~(.*?)~~/g, '<del>$1</del>');
  html = html.replace(/&lt;u&gt;(.*?)&lt;\/u&gt;/g, '<u>$1</u>');

  // Horizontal Rule
  html = html.replace(/^---$/gim, '<hr class="dae-hr" />');

  // Strictly disallow/sanitize images: convert ![alt](url) to text so no <img> tag renders
  html = html.replace(/!\[([^\]]*)\]\(([^)]*)\)/g, '<span class="dae-image-blocked" title="Images are omitted in article notes">[Image: $1]</span>');

  // Links
  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer" class="dae-link">$1</a>');

  // Tables (GFM) - match full consecutive lines starting and ending with |
  const tableRegex = /^(\|[^\n]+\|[ \t]*(?:\n\|[^\n]+\|[ \t]*)+)/gm;
  html = html.replace(tableRegex, (match) => {
    const rows = match
      .trim()
      .split('\n')
      .map((r) => r.trim())
      .filter(Boolean);
    if (rows.length < 2) return match;

    // Parse alignment from separator row if present
    let alignments = [];
    const sepRow = rows[1];
    if (sepRow && sepRow.replace(/[\s|:-]/g, '').length === 0) {
      alignments = sepRow
        .split('|')
        .slice(1, -1)
        .map((cell) => {
          const c = cell.trim();
          if (c.startsWith(':') && c.endsWith(':')) return 'center';
          if (c.endsWith(':')) return 'right';
          return 'left';
        });
    }

    let tableHtml = '<div class="dae-table-wrap"><table class="dae-table">';
    let isHeader = true;

    rows.forEach((row, i) => {
      if (row.replace(/[\s|:-]/g, '').length === 0) {
        isHeader = false;
        return;
      }
      const cells = row.split('|').slice(1, -1);
      if (isHeader && i === 0) {
        tableHtml += '<thead><tr>';
        cells.forEach((cell, idx) => {
          const align = alignments[idx] ? ` style="text-align:${alignments[idx]}"` : '';
          tableHtml += `<th${align}>${cell.trim()}</th>`;
        });
        tableHtml += '</tr></thead><tbody>';
      } else {
        tableHtml += '<tr>';
        cells.forEach((cell, idx) => {
          const align = alignments[idx] ? ` style="text-align:${alignments[idx]}"` : '';
          tableHtml += `<td${align}>${cell.trim()}</td>`;
        });
        tableHtml += '</tr>';
      }
    });
    tableHtml += '</tbody></table></div>';
    return tableHtml;
  });

  // Bullet and Numbered Lists
  html = html.replace(/^\s*-\s+(.*$)/gim, '<li class="dae-li-bullet">$1</li>');
  html = html.replace(/(<li class="dae-li-bullet">[\s\S]*?<\/li>)/gm, '<ul class="dae-ul">$1</ul>');
  html = html.replace(/<\/ul>\s*<ul class="dae-ul">/g, '');

  html = html.replace(/^\s*\d+\.\s+(.*$)/gim, '<li class="dae-li-num">$1</li>');
  html = html.replace(/(<li class="dae-li-num">[\s\S]*?<\/li>)/gm, '<ol class="dae-ol">$1</ol>');
  html = html.replace(/<\/ol>\s*<ol class="dae-ol">/g, '');

  // Paragraphs
  const lines = html.split('\n');
  const formattedLines = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return '';
    if (
      trimmed.startsWith('<h1') ||
      trimmed.startsWith('<h2') ||
      trimmed.startsWith('<h3') ||
      trimmed.startsWith('<h4') ||
      trimmed.startsWith('<h5') ||
      trimmed.startsWith('<h6') ||
      trimmed.startsWith('<blockquote') ||
      trimmed.startsWith('<div') ||
      trimmed.startsWith('<pre') ||
      trimmed.startsWith('<ul') ||
      trimmed.startsWith('<ol') ||
      trimmed.startsWith('<li') ||
      trimmed.startsWith('<table') ||
      trimmed.startsWith('<hr')
    ) {
      return line;
    }
    return `<p class="dae-p">${trimmed}</p>`;
  });

  return formattedLines.join('\n');
};

export function MarkdownRenderer({ content, className = '' }) {
  const containerRef = useRef(null);

  const renderedHTML = useMemo(() => {
    return renderArticleMarkdownToHTML(content);
  }, [content]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleCopyClick = (e) => {
      const btn = e.target.closest('.dae-codeblock-copy-btn');
      if (!btn) return;
      const codeEncoded = btn.getAttribute('data-code');
      if (!codeEncoded) return;
      const codeText = decodeURIComponent(codeEncoded);

      navigator.clipboard.writeText(codeText).then(() => {
        const originalText = btn.textContent;
        btn.textContent = 'Copied!';
        btn.classList.add('is-copied');
        setTimeout(() => {
          btn.textContent = originalText;
          btn.classList.remove('is-copied');
        }, 1800);
      }).catch(() => {});
    };

    container.addEventListener('click', handleCopyClick);
    return () => container.removeEventListener('click', handleCopyClick);
  }, [renderedHTML]);

  if (!content || typeof content !== 'string') return null;

  return (
    <div
      ref={containerRef}
      className={`dae-rendered-content ${className}`.trim()}
      dangerouslySetInnerHTML={{ __html: renderedHTML }}
    />
  );
}

export default MarkdownRenderer;
