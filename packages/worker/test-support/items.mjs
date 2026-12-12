export function rule(id, body = "Return a cursor for the next page.") {
  return {
    kind: "rule", id, when: {}, level: "must", summary: "Use cursors", body,
    owner: "Team", review_by: "2099-01-01",
  };
}

export const keyFor = ({ kind, id }) => `${kind}:${id}`;
export const itemPath = (key) => `/api/items/${encodeURIComponent(key)}`;

export function save(api, identity, item, etag = "*", key = keyFor(item)) {
  return api.request(`${itemPath(key)}/draft`, {
    ...identity, method: "PUT", headers: { "If-Match": etag }, json: item,
  });
}
