export interface ProviderCandidate {
  id: string;
  code: string;
  name: string;
  email: string;
  isActive: boolean;
  monthlyQuota: number;
  usedQuota: number;
}

export interface AllocationRuleConfig {
  requiredTotal: number;
  mandatoryProviderCodes: string[];
  rotatingProviderCodes: string[];
  rotationCursor: number;
}

export interface SelectedProviderSlot {
  provider: ProviderCandidate;
  assignmentType: "MANDATORY" | "ROTATION";
}

export type AllocationDecision =
  | {
      ok: true;
      selected: SelectedProviderSlot[];
      nextRotationCursor: number;
    }
  | {
      ok: false;
      reason: string;
      nextRotationCursor: number;
    };

/**
 * Pure deterministic lead allocation selector.
 *
 * Guarantees:
 * 1. Mandatory providers MUST all be active and have remaining quota (> 0).
 *    If any mandatory provider fails, returns ok: false with an explicit reason
 *    (never silently violates mandatory rules or creates partial allocations).
 * 2. Remaining slots are filled from rotatingProviderCodes starting at rotationCursor
 *    (persistent round-robin), skipping inactive/exhausted/already-selected providers.
 * 3. Every successful allocation assigns exactly requiredTotal (3) unique providers.
 * 4. Advances nextRotationCursor to the slot immediately after the last selected
 *    rotating provider so subsequent leads distribute fairly across the pool.
 */
export function selectProvidersForLead(
  rule: AllocationRuleConfig,
  providersByCode: Map<string, ProviderCandidate>
): AllocationDecision {
  const selected: SelectedProviderSlot[] = [];
  const selectedCodes = new Set<string>();
  const unavailableMandatory: string[] = [];

  // 1. Validate mandatory providers strictly
  for (const code of rule.mandatoryProviderCodes) {
    const provider = providersByCode.get(code);
    if (!provider) {
      unavailableMandatory.push(`${code} (not found in database)`);
      continue;
    }
    if (!provider.isActive) {
      unavailableMandatory.push(`${provider.name} is inactive`);
      continue;
    }
    if (provider.usedQuota >= provider.monthlyQuota) {
      unavailableMandatory.push(
        `${provider.name} has exhausted monthly quota (${provider.usedQuota}/${provider.monthlyQuota})`
      );
      continue;
    }
    if (!selectedCodes.has(provider.code)) {
      selectedCodes.add(provider.code);
      selected.push({ provider, assignmentType: "MANDATORY" });
    }
  }

  if (unavailableMandatory.length > 0) {
    return {
      ok: false,
      reason: `Mandatory allocation rule blocked: ${unavailableMandatory.join("; ")}.`,
      nextRotationCursor: rule.rotationCursor,
    };
  }

  // 2. Fill remaining slots via persistent round-robin rotation
  const needed = rule.requiredTotal - selected.length;
  const pool = rule.rotatingProviderCodes;

  if (needed < 0) {
    return {
      ok: false,
      reason: `Invalid rule configuration: mandatory providers (${selected.length}) exceed required total (${rule.requiredTotal}).`,
      nextRotationCursor: rule.rotationCursor,
    };
  }

  if (needed === 0) {
    return { ok: true, selected, nextRotationCursor: rule.rotationCursor };
  }

  if (pool.length === 0) {
    return {
      ok: false,
      reason: `No rotating provider pool configured to fill ${needed} remaining slot(s).`,
      nextRotationCursor: rule.rotationCursor,
    };
  }

  const startCursor = ((rule.rotationCursor % pool.length) + pool.length) % pool.length;
  let nextCursor = startCursor;
  const skippedReasons: string[] = [];

  for (let offset = 0; offset < pool.length && selected.length < rule.requiredTotal; offset++) {
    const idx = (startCursor + offset) % pool.length;
    const code = pool[idx];

    if (selectedCodes.has(code)) {
      continue;
    }

    const provider = providersByCode.get(code);
    if (!provider) {
      skippedReasons.push(`${code} missing`);
      continue;
    }
    if (!provider.isActive) {
      skippedReasons.push(`${provider.name} inactive`);
      continue;
    }
    if (provider.usedQuota >= provider.monthlyQuota) {
      skippedReasons.push(`${provider.name} quota full (${provider.usedQuota}/${provider.monthlyQuota})`);
      continue;
    }

    selectedCodes.add(provider.code);
    selected.push({ provider, assignmentType: "ROTATION" });
    nextCursor = (idx + 1) % pool.length;
  }

  if (selected.length < rule.requiredTotal) {
    const stillNeeded = rule.requiredTotal - selected.length;
    const details = skippedReasons.length > 0 ? ` Unavailable: ${skippedReasons.join(", ")}.` : "";
    return {
      ok: false,
      reason: `Insufficient eligible rotating providers: need ${stillNeeded} more slot(s) to reach ${rule.requiredTotal}.${details}`,
      nextRotationCursor: rule.rotationCursor,
    };
  }

  return {
    ok: true,
    selected,
    nextRotationCursor: nextCursor,
  };
}
