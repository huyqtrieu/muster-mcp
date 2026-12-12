export function submit(api, identity, items, title = "Update team standards") {
  return api.request("/api/changes", { ...identity, method: "POST", json: { title, items } });
}

export function review(api, identity, id, decision, note) {
  return api.request(`/api/changes/${id}/review`, { ...identity, method: "POST", json: { decision, note } });
}
