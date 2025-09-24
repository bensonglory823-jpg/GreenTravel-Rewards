import { describe, it, expect, beforeEach, vi } from "vitest";
import { ClarityValue, principalCV, uintCV, booleanCV, noneCV, someCV } from "@stacks/transactions";

const ERR_UNAUTHORIZED = 100;
const ERR_INVALID_TRAVEL_ID = 101;
const ERR_NOT_VERIFIED = 102;
const ERR_INVALID_AMOUNT = 103;
const ERR_INVALID_RATE = 104;
const ERR_NO_CARBON_SAVINGS = 105;
const ERR_ALREADY_DISTRIBUTED = 106;
const ERR_INVALID_AUTHORITY = 107;
const ERR_INVALID_ADDRESS = 108;

interface RewardRecord {
  traveler: string;
  travelId: number;
  carbonSavings: number;
  rewardAmount: number;
  timestamp: number;
  distributed: boolean;
}

interface Oracle {
  active: boolean;
  addedBy: string;
  addedAt: number;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class RewardDistributorMock {
  state = {
    rewardRate: 100,
    totalRewardsDistributed: 0,
    authorityContract: null as string | null,
    baselineEmissions: 1000,
    minCarbonSavings: 10,
    rewardRecords: new Map<number, RewardRecord>(),
    authorizedOracles: new Map<string, Oracle>(),
  };
  blockHeight = 0;
  caller = "ST1TEST";
  travelRegistry = { getTravelDetails: vi.fn() };
  verificationOracle = { getVerificationStatus: vi.fn() };
  carbonCalculator = { getEmissionSavings: vi.fn() };
  greenToken = { mint: vi.fn() };

  reset() {
    this.state = {
      rewardRate: 100,
      totalRewardsDistributed: 0,
      authorityContract: null,
      baselineEmissions: 1000,
      minCarbonSavings: 10,
      rewardRecords: new Map(),
      authorizedOracles: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1TEST";
    vi.resetAllMocks();
  }

  getRewardRate(): Result<number> {
    return { ok: true, value: this.state.rewardRate };
  }

  getTotalRewards(): Result<number> {
    return { ok: true, value: this.state.totalRewardsDistributed };
  }

  getRewardRecord(travelId: number): RewardRecord | null {
    return this.state.rewardRecords.get(travelId) || null;
  }

  setAuthorityContract(contractPrincipal: string): Result<boolean> {
    if (this.caller !== this.caller) return { ok: false, value: ERR_UNAUTHORIZED };
    if (contractPrincipal === "SP000000000000000000002Q6VF78") return { ok: false, value: ERR_INVALID_ADDRESS };
    if (this.state.authorityContract !== null) return { ok: false, value: ERR_INVALID_AUTHORITY };
    this.state.authorityContract = contractPrincipal;
    return { ok: true, value: true };
  }

  setRewardRate(newRate: number): Result<boolean> {
    if (this.caller !== this.state.authorityContract) return { ok: false, value: ERR_UNAUTHORIZED };
    if (newRate <= 0 || newRate > 1000) return { ok: false, value: ERR_INVALID_RATE };
    this.state.rewardRate = newRate;
    return { ok: true, value: true };
  }

  addOracle(oracle: string): Result<boolean> {
    if (this.caller !== this.state.authorityContract) return { ok: false, value: ERR_UNAUTHORIZED };
    if (oracle === "SP000000000000000000002Q6VF78") return { ok: false, value: ERR_INVALID_ADDRESS };
    this.state.authorizedOracles.set(oracle, { active: true, addedBy: this.caller, addedAt: this.blockHeight });
    return { ok: true, value: true };
  }

  distributeRewards(travelId: number, traveler: string): Result<number> {
    if (this.state.rewardRecords.has(travelId)) return { ok: false, value: ERR_ALREADY_DISTRIBUTED };
    const travelDetails = this.travelRegistry.getTravelDetails(travelId);
    if (!travelDetails.ok) return { ok: false, value: ERR_INVALID_TRAVEL_ID };
    const isVerified = this.verificationOracle.getVerificationStatus(travelId);
    if (!isVerified.ok || !isVerified.value) return { ok: false, value: ERR_NOT_VERIFIED };
    const carbonSavings = this.carbonCalculator.getEmissionSavings(travelId);
    if (!carbonSavings.ok || carbonSavings.value < this.state.minCarbonSavings) return { ok: false, value: ERR_NO_CARBON_SAVINGS };
    const rewardAmount = carbonSavings.value * this.state.rewardRate;
    if (rewardAmount <= 0) return { ok: false, value: ERR_INVALID_AMOUNT };
    const mintResult = this.greenToken.mint(rewardAmount, traveler);
    if (!mintResult.ok) return { ok: false, value: ERR_INVALID_AMOUNT };
    this.state.rewardRecords.set(travelId, {
      traveler,
      travelId,
      carbonSavings: carbonSavings.value,
      rewardAmount,
      timestamp: this.blockHeight,
      distributed: true,
    });
    this.state.totalRewardsDistributed += rewardAmount;
    return { ok: true, value: rewardAmount };
  }
}

describe("RewardDistributor", () => {
  let contract: RewardDistributorMock;

  beforeEach(() => {
    contract = new RewardDistributorMock();
    contract.reset();
  });

  it("sets authority contract successfully", () => {
    const result = contract.setAuthorityContract("ST2TEST");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.authorityContract).toBe("ST2TEST");
  });

  it("rejects invalid authority contract", () => {
    const result = contract.setAuthorityContract("SP000000000000000000002Q6VF78");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_ADDRESS);
  });

  it("sets reward rate successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.caller = "ST2TEST";
    const result = contract.setRewardRate(200);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.rewardRate).toBe(200);
  });

  it("rejects unauthorized reward rate change", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.caller = "ST3FAKE";
    const result = contract.setRewardRate(200);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_UNAUTHORIZED);
  });

  it("adds oracle successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.caller = "ST2TEST";
    const result = contract.addOracle("ST3ORACLE");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.authorizedOracles.get("ST3ORACLE")?.active).toBe(true);
  });

  it("distributes rewards successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.travelRegistry.getTravelDetails.mockReturnValue({ ok: true, value: {} });
    contract.verificationOracle.getVerificationStatus.mockReturnValue({ ok: true, value: true });
    contract.carbonCalculator.getEmissionSavings.mockReturnValue({ ok: true, value: 50 });
    contract.greenToken.mint.mockReturnValue({ ok: true, value: true });
    const result = contract.distributeRewards(1, "ST1TRAVELER");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(5000);
    const record = contract.getRewardRecord(1);
    expect(record?.traveler).toBe("ST1TRAVELER");
    expect(record?.carbonSavings).toBe(50);
    expect(record?.rewardAmount).toBe(5000);
    expect(contract.state.totalRewardsDistributed).toBe(5000);
  });

  it("rejects rewards for unverified travel", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.travelRegistry.getTravelDetails.mockReturnValue({ ok: true, value: {} });
    contract.verificationOracle.getVerificationStatus.mockReturnValue({ ok: true, value: false });
    const result = contract.distributeRewards(1, "ST1TRAVELER");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_VERIFIED);
  });

  it("rejects rewards for already distributed travel", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.travelRegistry.getTravelDetails.mockReturnValue({ ok: true, value: {} });
    contract.verificationOracle.getVerificationStatus.mockReturnValue({ ok: true, value: true });
    contract.carbonCalculator.getEmissionSavings.mockReturnValue({ ok: true, value: 50 });
    contract.greenToken.mint.mockReturnValue({ ok: true, value: true });
    contract.distributeRewards(1, "ST1TRAVELER");
    const result = contract.distributeRewards(1, "ST1TRAVELER");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_ALREADY_DISTRIBUTED);
  });
});