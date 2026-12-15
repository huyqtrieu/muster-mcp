const ruleKey = "rule:paging/orders";
const ruleUrl = "/api/items/rule%3Apaging%2Forders";
const ruleItem = {
  kind: "rule", id: "paging/orders", when: {}, level: "should", summary: "Check page bounds",
  body: "Test missing and empty pages.", owner: "member@example.test", review_by: "2099-12-01",
};
const createdAt = "2026-08-03T08:30:00Z";

function version(version, item = ruleItem) {
  return { version, item, digest: "0a10b21c32d4", author: "member@example.test", createdAt };
}

function ruleDetail(draftVersion, item = ruleItem, approvedVersion = 1) {
  const { item: _item, ...info } = version(draftVersion, item);
  return {
    key: ruleKey, kind: "rule", id: ruleItem.id,
    draft: { ...version(draftVersion, item), etag: `"orders-${draftVersion}"` },
    approved: approvedVersion === null ? null : version(approvedVersion),
    versions: draftVersion === 1 ? [info] : [info, {
      version: 1, digest: "0a10b21c32d4", author: "member@example.test", createdAt,
    }],
  };
}

const changeId = "9a7a03a7-2014-4221-a70a-3dd39dd24184";
const changeUrl = `/api/changes/${changeId}`;
const openChange = {
  id: changeId, title: "Clarify page tests", status: "open", author: "member@example.test",
  reviewer: null, note: null, createdAt, items: [{ key: ruleKey, version: 2, beforeVersion: 1, before: ruleItem,
    after: { ...ruleItem, summary: "Check missing page bounds" } }],
};
const overlapProblem = { error: "draft_already_in_review", detail: "Reload the item to find its open Change." };

export { ruleKey, ruleUrl, ruleItem, createdAt, version, ruleDetail, changeId, changeUrl, openChange, overlapProblem };
