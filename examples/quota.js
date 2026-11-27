function quota(used, limit) {
  if (limit <= 0) throw new Error("limit");
  const left = limit - used;
  if (left < 0) throw new Error("over");
  return left;
}

function label(left) {
  if (left === 0) return "empty";
  if (left < 0) return "over";
  return "open";
}
