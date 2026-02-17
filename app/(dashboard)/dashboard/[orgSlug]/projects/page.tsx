"use client";

import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useOrgSlug } from "@/hooks/use-org-slug";

export default function ProjectsPage() {
  const orgSlug = useOrgSlug();
  const org = useQuery(
    api.organizations.getBySlug,
    orgSlug ? { slug: orgSlug } : "skip"
  );
  const projects = useQuery(
    api.projects.listByOrg,
    orgSlug ? { orgSlug, limit: 100 } : "skip"
  );
  const integrations = useQuery(
    api.integrations.listByOrg,
    org?._id ? { orgId: org._id } : "skip"
  );
  const createProject = useMutation(api.projects.create);
  const removeProject = useMutation(api.projects.remove);

  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [externalId, setExternalId] = useState("");
  const [integrationId, setIntegrationId] = useState<Id<"integrations"> | "">("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const activeIntegrations = integrations?.filter((i) => i.status === "active") ?? [];

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!org?._id || !integrationId || !name.trim() || !slug.trim() || !externalId.trim()) {
      setError("Name, slug, external ID, and integration are required.");
      return;
    }
    setError(null);
    setLoading(true);
    try {
      await createProject({
        orgId: org._id,
        integrationId: integrationId as Id<"integrations">,
        name: name.trim(),
        slug: slug.trim().toLowerCase().replace(/[^a-z0-9-]/g, "-"),
        externalId: externalId.trim(),
      });
      setName("");
      setSlug("");
      setExternalId("");
      setIntegrationId("");
      setShowForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create project.");
    } finally {
      setLoading(false);
    }
  };

  const handleRemove = async (projectId: Id<"projects">) => {
    if (!confirm("Deactivate this project? It will be removed from the active list.")) return;
    try {
      await removeProject({ projectId });
    } catch (err) {
      console.error(err);
    }
  };

  const integrationMap = new Map(
    (integrations ?? []).map((i) => [i._id, i])
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Projects</h1>
          <p className="text-muted-foreground text-sm">
            Tracked repositories. Connect an integration first, then add projects.
          </p>
        </div>
        {org?._id && activeIntegrations.length > 0 && (
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="bg-primary text-primary-foreground hover:bg-primary/90 rounded-md px-4 py-2 text-sm font-medium"
          >
            {showForm ? "Cancel" : "New project"}
          </button>
        )}
      </div>

      {showForm && org?._id && (
        <form
          onSubmit={handleCreate}
          className="border-border bg-muted/30 flex flex-col gap-4 rounded-lg border p-4"
        >
          <h2 className="font-medium">Add project</h2>
          {error && (
            <p className="text-destructive text-sm" role="alert">
              {error}
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="proj-integration" className="text-muted-foreground mb-1 block text-xs font-medium">
                Integration
              </label>
              <select
                id="proj-integration"
                required
                value={integrationId}
                onChange={(e) => setIntegrationId(e.target.value as Id<"integrations">)}
                className="border-input bg-background w-full rounded-md border px-3 py-2 text-sm"
              >
                <option value="">Select integration</option>
                {activeIntegrations.map((i) => (
                  <option key={i._id} value={i._id}>
                    {i.provider} {i.providerOrgName ? `(${i.providerOrgName})` : ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="proj-name" className="text-muted-foreground mb-1 block text-xs font-medium">
                Name
              </label>
              <input
                id="proj-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="My Repo"
                className="border-input bg-background w-full rounded-md border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="proj-slug" className="text-muted-foreground mb-1 block text-xs font-medium">
                Slug (URL-safe)
              </label>
              <input
                id="proj-slug"
                type="text"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="my-repo"
                className="border-input bg-background w-full rounded-md border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="proj-external" className="text-muted-foreground mb-1 block text-xs font-medium">
                External ID (e.g. owner/repo)
              </label>
              <input
                id="proj-external"
                type="text"
                value={externalId}
                onChange={(e) => setExternalId(e.target.value)}
                placeholder="owner/repo"
                className="border-input bg-background w-full rounded-md border px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={loading}
              className="bg-primary text-primary-foreground hover:bg-primary/90 rounded-md px-4 py-2 text-sm font-medium disabled:opacity-50"
            >
              {loading ? "Creating…" : "Create project"}
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="border-input hover:bg-muted rounded-md border px-4 py-2 text-sm font-medium"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {projects === undefined ? (
        <div className="text-muted-foreground text-sm">Loading projects…</div>
      ) : projects.length === 0 ? (
        <div className="border-border bg-muted/20 rounded-lg border p-6">
          <p className="text-muted-foreground text-center">
            No projects yet. Connect an integration on the Integrations page, then click <strong>New project</strong> above.
          </p>
          {activeIntegrations.length > 0 && (
            <p className="text-muted-foreground mt-3 text-center text-sm">
              You have {activeIntegrations.length} integration(s). Add a project: choose the integration, set <strong>Name</strong> and <strong>Slug</strong>, and set <strong>External ID</strong> to the repo&apos;s full name (e.g. <code className="bg-muted rounded px-1">owner/repo</code>). That links the repo for Analytics.
            </p>
          )}
        </div>
      ) : (
        <div className="border-border overflow-hidden rounded-lg border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-border bg-muted/50">
                <th className="text-left p-3 font-medium">Name</th>
                <th className="text-left p-3 font-medium">Slug</th>
                <th className="text-left p-3 font-medium">External ID</th>
                <th className="text-left p-3 font-medium">Integration</th>
                <th className="w-24 p-3" />
              </tr>
            </thead>
            <tbody>
              {projects.map((p) => {
                const integration = integrationMap.get(p.integrationId);
                return (
                  <tr key={p._id} className="border-border border-t">
                    <td className="p-3">{p.name}</td>
                    <td className="text-muted-foreground p-3 font-mono text-xs">{p.slug}</td>
                    <td className="text-muted-foreground p-3 font-mono text-xs">{p.externalId}</td>
                    <td className="p-3">
                      {integration
                        ? `${integration.provider}${integration.providerOrgName ? ` (${integration.providerOrgName})` : ""}`
                        : "—"}
                    </td>
                    <td className="p-3">
                      <button
                        type="button"
                        onClick={() => handleRemove(p._id)}
                        className="text-destructive hover:underline text-xs"
                      >
                        Deactivate
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
