import { useRef, useState } from 'react';
import { setKeepCase } from '../model/capitals';
import { addCategory, removeCategory, setBoxCategory, updateCategory } from '../model/ops';
import { CATEGORY_COLORS, type Box, type Category, type Chart } from '../model/types';
import { CapsHint, useCapsField } from './CapsHint';
import { boxCaption, ColorField, Icon } from './controls';
import type { Apply } from './history';

/**
 * Main parts of the chart, such as "Physiology": each has a name, a colour
 * and its boxes, which take that colour. A box is in one category at most.
 */
export function CategoriesPanel({ chart, apply }: { chart: Chart; apply: Apply }) {
  const [name, setName] = useState('');
  const cats = chart.categories ?? [];
  const add = () => {
    apply((c) => addCategory(c, name.trim()).chart);
    setName('');
  };
  return (
    <div className="cat-panel">
      <section className="panel-section">
        <header className="row-head">
          <span className="row-title">Categories</span>
          {cats.length > 0 && <span className="row-meta">{cats.length}</span>}
        </header>
        <p className="hint">
          Name a main part of the chart, such as <i>Physiology</i>, pick its colour and tick its boxes: they take that
          background colour, and a legend below the chart names each category. A box can be in one category only.
        </p>
        <form
          className="cat-add"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <input
            value={name}
            placeholder="Category name, e.g. Physiology"
            aria-label="New category name"
            enterKeyHint="done"
            onChange={(e) => setName(e.target.value)}
          />
          <button type="submit" className="primary">
            <Icon name="plus" /> Add category
          </button>
        </form>
      </section>
      {cats.map((k) => (
        <CategoryCard key={k.id} chart={chart} apply={apply} cat={k} />
      ))}
    </div>
  );
}

function CategoryCard({ chart, apply, cat }: { chart: Chart; apply: Apply; cat: Category }) {
  const title = cat.name.trim() || 'Unnamed category';
  const nameOf = new Map((chart.categories ?? []).map((k) => [k.id, k.name.trim() || 'Unnamed category']));
  const groups: { title: string; boxes: Box[] }[] = chart.rows.map((r, i) => ({ title: `Row ${i + 1}`, boxes: r.boxes }));
  if (chart.sideBoxes?.length) groups.push({ title: 'Label boxes', boxes: chart.sideBoxes });
  const count = groups.reduce((n, g) => n + g.boxes.filter((b) => b.category === cat.id).length, 0);
  const ref = useRef<HTMLInputElement>(null);
  const caps = useCapsField(cat.name, ref);
  return (
    <section className="panel-section cat-card" aria-label={`Category ${title}`}>
      <div className="cat-head">
        <span className="cat-swatch" style={{ background: cat.color }} aria-hidden />
        <input
          ref={ref}
          className="cat-name"
          value={cat.name}
          placeholder="Category name"
          aria-label={`Name of the category “${title}”`}
          onFocus={caps.onFocus}
          onBlur={() => {
            caps.onBlur();
            // Leaving the name finishes it: a single word gets its capital now.
            apply((c) => c);
          }}
          onChange={(e) => {
            caps.onTyped(e.currentTarget);
            apply((c) => updateCategory(c, cat.id, { name: e.target.value }), `cat:${cat.id}`);
          }}
        />
        <span className="row-meta">
          {count} box{count === 1 ? '' : 'es'}
        </span>
        <button
          type="button"
          className="ghost icon danger"
          title="Delete this category (its boxes keep their own colour)"
          aria-label={`Delete the category “${title}”`}
          onClick={() => apply((c) => removeCategory(c, cat.id))}
        >
          <Icon name="trash" />
        </button>
      </div>
      <CapsHint
        typed={caps.typed}
        shown={cat.name}
        onKeep={() => {
          apply((c) => setKeepCase(c, cat.name, true, caps.typed));
          caps.forget();
        }}
      />
      <div className="cat-colors" role="radiogroup" aria-label={`Colour of “${title}”`}>
        {CATEGORY_COLORS.map((p) => (
          <button
            key={p.color}
            type="button"
            role="radio"
            aria-checked={cat.color === p.color}
            aria-label={p.name}
            title={p.name}
            className={`cat-color ${cat.color === p.color ? 'on' : ''}`}
            style={{ background: p.color }}
            onClick={() => apply((c) => updateCategory(c, cat.id, { color: p.color }))}
          />
        ))}
        <ColorField label="Other" value={cat.color} onChange={(color) => apply((c) => updateCategory(c, cat.id, { color }), `catc:${cat.id}`)} />
      </div>
      <div className="cat-boxes">
        {groups.map((g) =>
          g.boxes.length ? (
            <fieldset key={g.title} className="cat-group">
              <legend>{g.title}</legend>
              {g.boxes.map((b) => {
                const other = b.category && b.category !== cat.id && nameOf.has(b.category) ? nameOf.get(b.category) : undefined;
                return (
                  <label key={b.id} className={`cat-box ${other ? 'taken' : ''}`} title={other ? `Already in “${other}”` : undefined}>
                    <input
                      type="checkbox"
                      checked={b.category === cat.id}
                      disabled={!!other}
                      onChange={(e) => apply((c) => setBoxCategory(c, b.id, e.target.checked ? cat.id : null))}
                    />
                    <span>{boxCaption(b, 40)}</span>
                    {other && <span className="cat-other">in {other}</span>}
                  </label>
                );
              })}
            </fieldset>
          ) : null,
        )}
      </div>
    </section>
  );
}
