// Copyright (c) 2026 FicForge Contributors
// Licensed under the GNU Affero General Public License v3.0.

import { useState } from 'react';
import type { SimpleWritingDraftMessage } from '../types';
import { Card } from '../../shared/Card';
import { Button } from '../../shared/Button';
import { Spinner } from '../../shared/Spinner';
import { useTranslation } from '../../../i18n/useAppTranslation';

interface WritingDraftCardProps {
  message: SimpleWritingDraftMessage;
  isStreaming: boolean;
  onAccept: (messageId: string) => void;
  onRegenerate: (messageId: string) => void;
  onDiscard: (messageId: string) => void;
}

const PREVIEW_MAX = 600;

function StatusBadge({ message }: { message: SimpleWritingDraftMessage }) {
  switch (message.status) {
    case 'streaming':
      return (
        <span className="flex items-center gap-1 text-blue-400">
          <Spinner size="sm" />正在生成...
        </span>
      );
    case 'pending':
      return <span className="text-gray-400">待确认</span>;
    case 'accepted':
      return (
        <span className="text-green-500">
          ✓ 已接受为第 {message.chapterNum} 章 · rev {message.acceptedRevision ?? 1}
        </span>
      );
    case 'rejected':
    case 'discarded':
      return <span className="text-gray-400">已丢弃</span>;
    case 'error':
      return <span className="text-red-400">⚠ {message.errorMessage || '生成失败'}</span>;
  }
}

export function WritingDraftCard({
  message,
  isStreaming,
  onAccept,
  onRegenerate,
  onDiscard,
}: WritingDraftCardProps) {
  const { t } = useTranslation();
  const wordCount = message.content.length;
  const isLong = wordCount > PREVIEW_MAX;
  const [expanded, setExpanded] = useState(false);
  const showFull = isStreaming || !isLong || expanded;
  const displayContent =
    isStreaming && wordCount === 0
      ? 'AI 正在思考...'
      : showFull
        ? message.content
        : message.content.slice(0, PREVIEW_MAX);
  const showActions =
    message.status === 'streaming' || message.status === 'pending' || message.status === 'error';

  return (
    <Card className="my-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm mb-3">
        <span className="text-text/70">
          🤖 第 {message.chapterNum} 章 · Draft {message.draftLabel} · {wordCount}字
        </span>
        <span className="text-sm">
          <StatusBadge message={message} />
        </span>
      </div>
      <div className="whitespace-pre-wrap break-words leading-relaxed text-text/90 mb-3">
        {displayContent}
      </div>
      {!isStreaming && isLong && (
        <div className="mb-3">
          <Button
            tone="neutral" fill="plain" size="sm"
            onClick={() => setExpanded((prev) => !prev)}
          >
            {expanded
              ? t('simple.draftCard.collapse', { defaultValue: '折叠' })
              : t('simple.draftCard.expand', { defaultValue: '展开全文' })}
          </Button>
        </div>
      )}
      {showActions && (
        <div className="flex flex-wrap gap-2">
          {(message.status === 'pending' || message.status === 'error') && (
            <Button
              tone="accent" size="sm"
              disabled={isStreaming}
              onClick={() => onAccept(message.id)}
            >
              {message.status === 'error'
                ? t('simple.draftCard.retryAccept', {
                    defaultValue: '↻ 重试接受为第 {{num}} 章',
                    num: message.chapterNum,
                  })
                : t('simple.draftCard.accept', {
                    defaultValue: '✓ 接受为第 {{num}} 章',
                    num: message.chapterNum,
                  })}
            </Button>
          )}
          <Button
            tone="neutral" fill="outline" size="sm"
            disabled={isStreaming}
            onClick={() => onRegenerate(message.id)}
          >
            {t('simple.draftCard.regenerate', { defaultValue: '↻ 再生成' })}
          </Button>
          <Button
            tone="destructive" fill="outline" size="sm"
            disabled={isStreaming}
            onClick={() => onDiscard(message.id)}
          >
            {t('simple.draftCard.discard', { defaultValue: '✗ 丢弃' })}
          </Button>
        </div>
      )}
    </Card>
  );
}
