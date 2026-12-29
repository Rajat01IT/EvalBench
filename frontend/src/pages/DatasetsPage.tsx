import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Empty,
  ErrorBanner,
  Layout,
  PageHeader,
  SuccessBanner,
} from "../components/Layout";
import { api } from "../services/api";
import type { TestCase } from "../types";

export function DatasetsPage() {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const datasets = useQuery({ queryKey: ["datasets"], queryFn: api.datasets });
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [uploadId, setUploadId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [uploading, setUploading] = useState(false);

  const [editingMeta, setEditingMeta] = useState(false);
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");

  const [editingCaseId, setEditingCaseId] = useState<string | null>(null);
  const [editCase, setEditCase] = useState<Partial<TestCase>>({});

  const [newCase, setNewCase] = useState({
    id: "",
    category: "general",
    input: "",
    expected_output: "",
    evaluation_type: "exact_match",
  });

  const detail = useQuery({
    queryKey: ["dataset", selectedId],
    queryFn: () => api.dataset(selectedId!),
    enabled: !!selectedId,
  });

  const create = useMutation({
    mutationFn: () => api.createDataset({ name, description: description || undefined, test_cases: [] }),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["datasets"] });
      setName("");
      setDescription("");
      setUploadId(created.id);
      setSelectedId(created.id);
      setFeedback({ type: "ok", text: `Created dataset "${created.name}".` });
    },
    onError: (err: Error) => setFeedback({ type: "err", text: err.message }),
  });

  const updateMeta = useMutation({
    mutationFn: () => api.updateDataset(selectedId!, { name: editName, description: editDesc }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["datasets"] });
      queryClient.invalidateQueries({ queryKey: ["dataset", selectedId] });
      setEditingMeta(false);
      setFeedback({ type: "ok", text: "Dataset details updated." });
    },
    onError: (err: Error) => setFeedback({ type: "err", text: err.message }),
  });

  const remove = useMutation({
    mutationFn: ({ id, force }: { id: string; force: boolean }) => api.deleteDataset(id, force),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["datasets"] });
      setSelectedId(null);
      setFeedback({ type: "ok", text: "Dataset deleted." });
    },
    onError: (err: Error) => setFeedback({ type: "err", text: err.message }),
  });

  const addCase = useMutation({
    mutationFn: () =>
      api.addTestCase(selectedId!, {
        id: newCase.id,
        category: newCase.category,
        input: newCase.input,
        expected_output: newCase.expected_output || undefined,
        evaluation_type: newCase.evaluation_type,
        metadata: {},
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["dataset", selectedId] });
      queryClient.invalidateQueries({ queryKey: ["datasets"] });
      setNewCase({ id: "", category: "general", input: "", expected_output: "", evaluation_type: "exact_match" });
      setFeedback({ type: "ok", text: "Test case added (dataset version incremented)." });
    },
    onError: (err: Error) => setFeedback({ type: "err", text: err.message }),
  });

  const updateCase = useMutation({
    mutationFn: ({ caseId, body }: { caseId: string; body: Partial<TestCase> }) =>
      api.updateTestCase(selectedId!, caseId, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["dataset", selectedId] });
      queryClient.invalidateQueries({ queryKey: ["datasets"] });
      setEditingCaseId(null);
      setEditCase({});
      setFeedback({ type: "ok", text: "Test case updated (dataset version incremented)." });
    },
    onError: (err: Error) => setFeedback({ type: "err", text: err.message }),
  });

  const removeCase = useMutation({
    mutationFn: (caseId: string) => api.deleteTestCase(selectedId!, caseId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["dataset", selectedId] });
      queryClient.invalidateQueries({ queryKey: ["datasets"] });
    },
    onError: (err: Error) => setFeedback({ type: "err", text: err.message }),
  });

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!uploadId || !file) return;
    setFeedback(null);
    setUploading(true);
    try {
      const res = await api.uploadDataset(uploadId, file);
      queryClient.invalidateQueries({ queryKey: ["datasets"] });
      queryClient.invalidateQueries({ queryKey: ["dataset", uploadId] });
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setFeedback({ type: "ok", text: `Imported ${res.imported} cases (v${res.dataset_version}).` });
    } catch (err) {
      setFeedback({ type: "err", text: err instanceof Error ? err.message : "Upload failed" });
    } finally {
      setUploading(false);
    }
  }

  return (
    <Layout>
      <PageHeader title="Datasets" subtitle="Upload CSV, JSON, or JSONL datasets with schema validation, duplicate checks, versioning, and preview" />
      {feedback && (feedback.type === "ok" ? <SuccessBanner message={feedback.text} /> : <ErrorBanner message={feedback.text} />)}
      {datasets.error && <ErrorBanner message={(datasets.error as Error).message} />}

      <div className="two-column">
        <section className="card">
          <h2>Dataset library</h2>
          {datasets.isLoading && <p className="muted">Loading datasets...</p>}
          {(datasets.data || []).map((dataset) => (
            <div className="dataset-row" key={dataset.id}>
              <div>
                <strong>
                  {dataset.name}{" "}
                  <span className="status">v{dataset.version}</span>
                  {dataset.is_public_demo && <span className="status completed" style={{ marginLeft: 6 }}>DEMO</span>}
                </strong>
                <p>{dataset.test_case_count} cases · {dataset.source_format} · {dataset.categories.join(", ") || "no categories"}</p>
              </div>
              <div className="row-actions">
                <button
                  className="button secondary small"
                  onClick={() => {
                    setSelectedId(dataset.id);
                    setEditingMeta(false);
                    setEditingCaseId(null);
                  }}
                >
                  Preview
                </button>
                {dataset.editable && (
                  <button
                    className="button danger small"
                    onClick={() => {
                      if (window.confirm(`Delete dataset "${dataset.name}"? Historical benchmark snapshots remain intact.`)) {
                        remove.mutate({ id: dataset.id, force: true });
                      }
                    }}
                  >
                    Delete
                  </button>
                )}
              </div>
            </div>
          ))}
          {!datasets.isLoading && !(datasets.data || []).length && <Empty text="No datasets yet." />}
        </section>

        <section className="card">
          <h2>Create dataset</h2>
          <form onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
            <label>Name<input required value={name} onChange={(e) => setName(e.target.value)} placeholder="QA Reasoning Suite" /></label>
            <label>Description<input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional description" /></label>
            <button className="button" type="submit" disabled={create.isPending}>Create dataset</button>
          </form>

          <form className="upload-form" onSubmit={(e) => void handleUpload(e)}>
            <h2>Upload test cases (CSV, JSON, JSONL)</h2>
            <label>
              Target dataset
              <select required value={uploadId} onChange={(e) => setUploadId(e.target.value)}>
                <option value="">Select editable dataset</option>
                {(datasets.data || []).filter((d) => d.editable).map((d) => (
                  <option key={d.id} value={d.id}>{d.name} (v{d.version})</option>
                ))}
              </select>
            </label>
            <label>
              File (.csv, .json, .jsonl)
              <input ref={fileInputRef} type="file" accept=".csv,.json,.jsonl" onChange={(e) => setFile(e.target.files?.[0] || null)} />
            </label>
            <button className="button secondary" type="submit" disabled={uploading || !uploadId || !file}>
              {uploading ? "Uploading..." : "Upload file"}
            </button>
          </form>
        </section>
      </div>

      {selectedId && detail.data && (
        <section className="card">
          <div className="table-actions">
            <div>
              <h2>Preview: {detail.data.name} (v{detail.data.version})</h2>
              <p className="muted small">Hash: {detail.data.content_hash?.slice(0, 16) || "n/a"}</p>
            </div>
            <div className="row-actions">
              {detail.data.editable && !editingMeta && (
                <button
                  className="button secondary small"
                  onClick={() => {
                    setEditName(detail.data!.name);
                    setEditDesc(detail.data!.description || "");
                    setEditingMeta(true);
                  }}
                >
                  Edit details
                </button>
              )}
              <button className="button secondary small" onClick={() => setSelectedId(null)}>Close</button>
            </div>
          </div>

          {editingMeta && (
            <form
              className="section-box"
              style={{ marginBottom: 14 }}
              onSubmit={(e) => {
                e.preventDefault();
                updateMeta.mutate();
              }}
            >
              <div className="form-grid">
                <label>Name<input required value={editName} onChange={(e) => setEditName(e.target.value)} /></label>
                <label>Description<input value={editDesc} onChange={(e) => setEditDesc(e.target.value)} /></label>
              </div>
              <div className="row-actions">
                <button className="button small" type="submit" disabled={updateMeta.isPending}>Save changes</button>
                <button className="button secondary small" type="button" onClick={() => setEditingMeta(false)}>Cancel</button>
              </div>
            </form>
          )}

          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Category</th>
                  <th>Input</th>
                  <th>Expected</th>
                  <th>Evaluator</th>
                  {detail.data.editable && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {(detail.data.test_cases || []).map((tc) => {
                  const isEditing = editingCaseId === tc.case_id && !!tc.case_id;
                  return (
                    <tr key={tc.case_id || tc.id}>
                      <td><code>{tc.id}</code></td>
                      <td>
                        {isEditing ? (
                          <input value={editCase.category || ""} onChange={(e) => setEditCase({ ...editCase, category: e.target.value })} />
                        ) : (
                          tc.category
                        )}
                      </td>
                      <td>
                        {isEditing ? (
                          <textarea rows={2} value={editCase.input || ""} onChange={(e) => setEditCase({ ...editCase, input: e.target.value })} />
                        ) : (
                          tc.input
                        )}
                      </td>
                      <td>
                        {isEditing ? (
                          <input value={editCase.expected_output || ""} onChange={(e) => setEditCase({ ...editCase, expected_output: e.target.value })} />
                        ) : (
                          tc.expected_output || "—"
                        )}
                      </td>
                      <td>
                        {isEditing ? (
                          <select
                            value={editCase.evaluation_type || "exact_match"}
                            onChange={(e) => setEditCase({ ...editCase, evaluation_type: e.target.value })}
                          >
                            <option value="exact_match">exact_match</option>
                            <option value="contains">contains</option>
                            <option value="keyword_match">keyword_match</option>
                            <option value="numeric_tolerance">numeric_tolerance</option>
                            <option value="json_validation">json_validation</option>
                            <option value="custom_python">custom_python</option>
                            <option value="llm_judge">llm_judge</option>
                          </select>
                        ) : (
                          <span className="status">{tc.evaluation_type}</span>
                        )}
                      </td>
                      {detail.data?.editable && tc.case_id && (
                        <td className="row-actions">
                          {isEditing ? (
                            <>
                              <button
                                className="button small"
                                onClick={() => updateCase.mutate({ caseId: tc.case_id!, body: editCase })}
                                disabled={updateCase.isPending}
                              >
                                Save
                              </button>
                              <button className="button secondary small" onClick={() => setEditingCaseId(null)}>Cancel</button>
                            </>
                          ) : (
                            <>
                              <button
                                className="button secondary small"
                                onClick={() => {
                                  setEditingCaseId(tc.case_id!);
                                  setEditCase({
                                    category: tc.category,
                                    input: tc.input,
                                    expected_output: tc.expected_output || "",
                                    evaluation_type: tc.evaluation_type,
                                  });
                                }}
                              >
                                Edit
                              </button>
                              <button className="button danger small" onClick={() => removeCase.mutate(tc.case_id!)}>Remove</button>
                            </>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {detail.data.editable && (
            <form className="upload-form" onSubmit={(e) => { e.preventDefault(); addCase.mutate(); }}>
              <h2>Add test case</h2>
              <div className="form-grid">
                <label>External ID<input required value={newCase.id} onChange={(e) => setNewCase({ ...newCase, id: e.target.value })} placeholder="tc_001" /></label>
                <label>Category<input required value={newCase.category} onChange={(e) => setNewCase({ ...newCase, category: e.target.value })} /></label>
                <label>
                  Evaluation type
                  <select value={newCase.evaluation_type} onChange={(e) => setNewCase({ ...newCase, evaluation_type: e.target.value })}>
                    <option value="exact_match">exact_match</option>
                    <option value="contains">contains</option>
                    <option value="keyword_match">keyword_match</option>
                    <option value="numeric_tolerance">numeric_tolerance</option>
                    <option value="json_validation">json_validation</option>
                    <option value="custom_python">custom_python</option>
                    <option value="llm_judge">llm_judge</option>
                  </select>
                </label>
                <label>Expected output<input value={newCase.expected_output} onChange={(e) => setNewCase({ ...newCase, expected_output: e.target.value })} /></label>
              </div>
              <label>Input prompt<textarea required rows={2} value={newCase.input} onChange={(e) => setNewCase({ ...newCase, input: e.target.value })} /></label>
              <button className="button" type="submit" disabled={addCase.isPending}>Add case</button>
            </form>
          )}
        </section>
      )}
    </Layout>
  );
}
