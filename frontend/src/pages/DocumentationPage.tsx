import { useMemo, useState } from "react";
import { BookOpen, Search } from "lucide-react";
import { Layout, PageHeader, Empty } from "../components/Layout";
import { GLOSSARY, HELP_GUIDES } from "../data/glossary";

export function DocumentationPage() {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();

  const filteredGuides = useMemo(
    () =>
      !q
        ? HELP_GUIDES
        : HELP_GUIDES.filter(
            (g) =>
              g.title.toLowerCase().includes(q) ||
              g.summary.toLowerCase().includes(q) ||
              g.category.toLowerCase().includes(q) ||
              g.steps.some((s) => s.toLowerCase().includes(q)),
          ),
    [q],
  );

  const filteredGlossary = useMemo(
    () =>
      !q
        ? GLOSSARY
        : GLOSSARY.filter(
            (item) =>
              item.term.toLowerCase().includes(q) ||
              item.short.toLowerCase().includes(q) ||
              item.example.toLowerCase().includes(q),
          ),
    [q],
  );

  return (
    <Layout>
      <PageHeader
        title="Documentation & Help Center"
        subtitle="Plain-English guides for connecting AI providers, running fair tests, and reading results"
      />

      <section className="card">
        <label className="search-field">
          <Search size={16} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search guides, errors (e.g. 429, Gemini), or glossary terms (e.g. P95, tokens)..."
          />
        </label>
      </section>

      <section className="card">
        <h2>Step-by-step guides ({filteredGuides.length})</h2>
        {filteredGuides.length ? (
          <div className="guides-grid">
            {filteredGuides.map((guide) => (
              <article className="guide-card" key={guide.id}>
                <span className="status">{guide.category}</span>
                <h3>{guide.title}</h3>
                <p className="muted small">{guide.summary}</p>
                <ol>
                  {guide.steps.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </article>
            ))}
          </div>
        ) : (
          <Empty icon={<BookOpen size={24} />} text="No guides matched your search." />
        )}
      </section>

      <section className="card" id="glossary">
        <h2>Plain-English Glossary ({filteredGlossary.length})</h2>
        {filteredGlossary.length ? (
          <div className="glossary-grid">
            {filteredGlossary.map((entry) => (
              <div className="glossary-item" key={entry.key}>
                <strong>{entry.term}</strong>
                <p>{entry.short}</p>
                <span className="glossary-example">Example: {entry.example}</span>
              </div>
            ))}
          </div>
        ) : (
          <Empty text="No glossary terms matched your search." />
        )}
      </section>
    </Layout>
  );
}
