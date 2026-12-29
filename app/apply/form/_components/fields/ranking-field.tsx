'use client';

import { motion, Reorder, useDragControls } from 'motion/react';
import { useEffect, useRef, useState } from 'react';

import {
  CloseIcon,
  DownIcon,
  GripIcon,
  UpIcon,
} from '../../../_components/icons';
import { fieldId, GroupField, type FieldProps } from './shell';

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'];

function slotText(position: number): string {
  const ordinal = ORDINALS[position];
  return ordinal ? `Your ${ordinal} choice` : `Your choice ${position + 1}`;
}

type Action = 'up' | 'down' | 'add';

/**
 * Options start in no order at all. Choosing one puts it next in the ranking;
 * after that it moves by its handle, or by its buttons.
 */
export function RankingField(props: FieldProps<string[]>) {
  const { question, value = [], onChange } = props;
  const { key, options } = question;
  const ranked = value.filter((option) => options.includes(option));
  const pool = options.filter((option) => !ranked.includes(option));

  const [message, setMessage] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const focusNext = useRef<{ option: string; action: Action } | null>(null);

  // Moving an item in the page drops focus, so give it back.
  useEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    const buttons =
      rootRef.current?.querySelectorAll<HTMLButtonElement>('[data-option]');
    [...(buttons ?? [])]
      .find(
        ({ dataset }) =>
          dataset.option === target.option && dataset.action === target.action,
      )
      ?.focus();
  });

  function place(option: string, index: number) {
    const rest = ranked.filter((other) => other !== option);
    const next = [...rest.slice(0, index), option, ...rest.slice(index)];
    setMessage(`${option}, ${next.indexOf(option) + 1} of ${options.length}`);
    onChange(next);
  }

  function add(option: string) {
    const following = pool[pool.indexOf(option) + 1] ?? pool[0];
    focusNext.current =
      following && following !== option
        ? { option: following, action: 'add' }
        : { option, action: 'up' };
    place(option, ranked.length);
  }

  function move(option: string, action: 'up' | 'down') {
    const index = ranked.indexOf(option) + (action === 'up' ? -1 : 1);
    if (index < 0 || index >= ranked.length) return;
    focusNext.current = { option, action };
    place(option, index);
  }

  function remove(option: string) {
    focusNext.current = { option, action: 'add' };
    setMessage(`${option} is not ranked`);
    onChange(ranked.filter((other) => other !== option));
  }

  /** Let go over the ranking, and it lands between the items around it. */
  function drop(option: string, y: number) {
    const area = listRef.current?.getBoundingClientRect();
    if (!area || y < area.top - 30 || y > area.bottom + 30) return;
    const items = listRef.current?.querySelectorAll('[data-ranked]') ?? [];
    const index = [...items].filter((item) => {
      const { top, height } = item.getBoundingClientRect();
      return top + height / 2 < y;
    }).length;
    place(option, index);
  }

  return (
    <GroupField {...props} describedByMore={[`${fieldId(key)}-how`]}>
      <div ref={rootRef}>
        <p id={`${fieldId(key)}-how`} className="ap-muted -mt-2 mb-4">
          Pick your favorite first, then the next. To change the order, drag or
          use the arrows.
        </p>

        <div ref={listRef}>
          <Reorder.Group
            as="ol"
            axis="y"
            values={ranked}
            onReorder={onChange}
            aria-label="Your ranking"
            className="grid gap-2"
          >
            {ranked.map((option, index) => (
              <RankedItem
                key={option}
                option={option}
                index={index}
                isLast={index === ranked.length - 1}
                focusId={index === 0 && pool.length === 0 ? fieldId(key) : undefined}
                onMove={(action) => move(option, action)}
                onRemove={() => remove(option)}
              />
            ))}
          </Reorder.Group>
          {pool.length > 0 ? (
            <p
              className={`ap-rank-slot ${ranked.length > 0 ? 'mt-2' : ''}`}
            >
              {slotText(ranked.length)}
            </p>
          ) : null}
        </div>

        {pool.length > 0 ? (
          <ul aria-label="Not ranked yet" className="mt-5 grid gap-2">
            {pool.map((option, index) => (
              <PoolItem
                key={option}
                option={option}
                focusId={index === 0 ? fieldId(key) : undefined}
                onAdd={() => add(option)}
                onDrop={(y) => drop(option, y)}
              />
            ))}
          </ul>
        ) : null}

        <p role="status" className="sr-only">
          {message}
        </p>
      </div>
    </GroupField>
  );
}

/** For a mouse or a finger. The buttons do the same for everyone else. */
function Grip({ controls }: { controls: ReturnType<typeof useDragControls> }) {
  return (
    <span
      aria-hidden="true"
      className="ap-rank-grip"
      onPointerDown={(event) => controls.start(event)}
    >
      <GripIcon />
    </span>
  );
}

function RankedItem({
  option,
  index,
  isLast,
  focusId,
  onMove,
  onRemove,
}: {
  option: string;
  index: number;
  isLast: boolean;
  focusId: string | undefined;
  onMove: (action: 'up' | 'down') => void;
  onRemove: () => void;
}) {
  const controls = useDragControls();
  return (
    <Reorder.Item
      value={option}
      dragListener={false}
      dragControls={controls}
      className="ap-rank-item ap-rank-ranked relative"
      data-ranked="true"
      whileDrag={{ zIndex: 1, boxShadow: '0 14px 30px -14px rgb(10 20 40 / 0.5)' }}
    >
      <Grip controls={controls} />
      <span className="ap-rank-number">{index + 1}</span>
      <span className="ap-rank-name">{option}</span>
      <span className="ap-rank-buttons">
        {/* Not `disabled`, which would drop focus at either end of the list. */}
        <button
          id={focusId}
          type="button"
          className="ap-icon-button"
          data-option={option}
          data-action="up"
          aria-label={`Move ${option} up`}
          aria-disabled={index === 0}
          onClick={() => onMove('up')}
        >
          <UpIcon />
        </button>
        <button
          type="button"
          className="ap-icon-button"
          data-option={option}
          data-action="down"
          aria-label={`Move ${option} down`}
          aria-disabled={isLast}
          onClick={() => onMove('down')}
        >
          <DownIcon />
        </button>
        <button
          type="button"
          className="ap-icon-button"
          aria-label={`Take ${option} out of the ranking`}
          onClick={onRemove}
        >
          <CloseIcon />
        </button>
      </span>
    </Reorder.Item>
  );
}

function PoolItem({
  option,
  focusId,
  onAdd,
  onDrop,
}: {
  option: string;
  focusId: string | undefined;
  onAdd: () => void;
  onDrop: (y: number) => void;
}) {
  const controls = useDragControls();
  return (
    <motion.li
      layout="position"
      drag
      dragListener={false}
      dragControls={controls}
      dragSnapToOrigin
      dragMomentum={false}
      className="ap-rank-item relative"
      whileDrag={{ zIndex: 1, boxShadow: '0 14px 30px -14px rgb(10 20 40 / 0.5)' }}
      onDragEnd={(event) => {
        const y =
          'changedTouches' in event
            ? event.changedTouches[0]?.clientY
            : event.clientY;
        if (y !== undefined) onDrop(y);
      }}
    >
      <Grip controls={controls} />
      <button
        id={focusId}
        type="button"
        className="min-h-12 flex-1 cursor-pointer pr-4 text-left"
        data-option={option}
        data-action="add"
        aria-label={`Rank ${option} next`}
        onClick={onAdd}
      >
        {option}
      </button>
    </motion.li>
  );
}
