import { TokenType, tokenize } from '@csstools/css-tokenizer';

function styleCommentRanges(sourceCode, node) {
  if (node.type !== 'VElement' && node.type !== 'VDocumentFragment') return [];
  if (node.name !== 'style' || !node.endTag) {
    return node.children.flatMap((child) => styleCommentRanges(sourceCode, child));
  }

  const start = node.startTag.range[1];
  const css = sourceCode.text.slice(start, node.endTag.range[0]);
  return tokenize({ css })
    .filter(([type]) => type === TokenType.Comment)
    .map(([, , from, to]) => [start + from, start + to + 1]);
}

function commentRanges(sourceCode) {
  if (sourceCode.ast.type === 'StyleSheet') {
    return sourceCode.comments.map(({ loc }) => [loc.start.offset, loc.end.offset]);
  }

  const ranges = sourceCode.getAllComments().map(({ range }) => range);
  const document = sourceCode.parserServices.getDocumentFragment?.();
  if (document) {
    const comments = document.comments.filter(
      ({ type, value }) => type !== 'HTMLBogusComment' || !/^doctype\b/i.test(value),
    );
    ranges.push(...comments.map(({ range }) => range));
    ranges.push(...styleCommentRanges(sourceCode, document));
  }
  return ranges;
}

function linesWithoutComments(sourceCode) {
  const ranges = commentRanges(sourceCode).sort(([a], [b]) => a - b);
  const fragments = [];
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (end <= cursor) continue;
    fragments.push(sourceCode.text.slice(cursor, Math.max(cursor, start)));
    // 保留换行和列宽，使告警位置与原文件一致。
    fragments.push(
      sourceCode.text.slice(Math.max(cursor, start), end).replace(/[^\r\n\u2028\u2029]/g, ' '),
    );
    cursor = end;
  }
  fragments.push(sourceCode.text.slice(cursor));
  return fragments.join('').split(/\r\n|[\r\n\u2028\u2029]/);
}

const warningLimit = 1000;
const errorLimit = 1200;
const lineNumbersBySource = new WeakMap();

function rule(minimum, maximum = Infinity) {
  return {
    meta: {
      schema: [],
      messages: { tooLong: '文件有 {{count}} 行有效代码，超过 {{limit}} 行。请拆分文件。' },
    },
    create(context) {
      const { sourceCode } = context;
      const isCss = sourceCode.ast.type === 'StyleSheet';
      return {
        [isCss ? 'StyleSheet' : 'Program']() {
          if (!lineNumbersBySource.has(sourceCode)) {
            const lines = linesWithoutComments(sourceCode);
            lineNumbersBySource.set(
              sourceCode,
              lines.flatMap((line, index) => (line.trim() ? [index + 1] : [])),
            );
          }
          const lines = lineNumbersBySource.get(sourceCode);
          if (lines.length > minimum && lines.length <= maximum) {
            context.report({
              loc: { line: lines[minimum], column: isCss ? 1 : 0 },
              messageId: 'tooLong',
              data: { count: lines.length, limit: minimum },
            });
          }
        },
      };
    },
  };
}

export default {
  rules: {
    'effective-lines-warning': rule(warningLimit, errorLimit),
    'effective-lines-limit': rule(errorLimit),
    'centralize-ui-copy': {
      meta: {
        schema: [],
        messages: { centralize: '请将界面中的汉字文案移至 src/app/strings.ts。' },
      },
      create(context) {
        return {
          Program() {
            for (const [index, line] of linesWithoutComments(context.sourceCode).entries()) {
              const column = line.search(/\p{Script=Han}/u);
              if (column < 0) continue;
              context.report({ loc: { line: index + 1, column }, messageId: 'centralize' });
            }
          },
        };
      },
    },
  },
};
