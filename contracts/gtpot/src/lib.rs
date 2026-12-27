#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, token, Address, BytesN, Env, String, Vec,
};

const MIN_CONTRIBUTION: i128 = 10_000_000;
const MIN_MEMBERS: u32 = 3;
const MAX_MEMBERS: u32 = 10;
const MAX_NAME_LENGTH: u32 = 128;
const TTL_THRESHOLD: u32 = 100_000;
const TTL_EXTEND_TO: u32 = 500_000;
const MAX_CONTRIBUTION_RECORDS: u32 = 100;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum GTPotError {
    NotInitialized = 1,
    AlreadyInitialized = 2,
    InvalidSAC = 3,
    InvalidPotId = 4,
    PotAlreadyExists = 5,
    UnknownPot = 6,
    InvalidMemberCount = 7,
    InvalidAmount = 8,
    AlreadyMember = 9,
    NotMember = 10,
    MemberAlreadyContributed = 11,
    AlreadyContributed = 12,
    RoundNotFunded = 13,
    PayoutComplete = 14,
    InsufficientFunds = 15,
    Unauthorized = 16,
    InvalidLifecycle = 17,
    CreatorCuratorExitBlocked = 18,
    ExitBelowMinimum = 19,
    ExitRequestMissing = 20,
    AlreadyExited = 21,
    ElectionOpen = 22,
    ElectionClosed = 23,
    AlreadyVoted = 24,
    InvalidCandidate = 25,
    FailureReviewOpen = 26,
    FailureReviewClosed = 27,
    AlreadyConfirmed = 28,
    PayoutAlreadyOccurred = 29,
    RefundMissing = 30,
    RefundAlreadyClaimed = 31,
    BurnNotEligible = 32,
    PotCompleted = 33,
    ArithmeticError = 34,
    NoActiveFailureReview = 35,
    UnanimityNotReached = 36,
    InsufficientActualBalance = 37,
    InvalidName = 38,
    InvalidContributionId = 39,
    InvalidNetwork = 40,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Network {
    Testnet = 1,
    Mainnet = 2,
    Futurenet = 3,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Lifecycle {
    AwaitingMembers = 1,
    Ready = 2,
    Collecting = 3,
    PayoutReady = 4,
    BetweenRounds = 5,
    Completed = 6,
    FailureReview = 7,
    RefundInProgress = 8,
    FailedRefunded = 9,
    BurnRefundInProgress = 10,
    Burned = 11,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct State {
    pub initializer: Address,
    pub network: Network,
    pub sac: Address,
    pub aggregate_held: i128,
    pub aggregate_owed: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Pot {
    pub pot_id: String,
    pub name: String,
    pub creator: Address,
    pub curator: Address,
    pub members: Vec<Address>,
    pub active_count: u32,
    pub target_count: u32,
    pub fixed_contribution: i128,
    pub round: u32,
    pub contribution_count: u32,
    pub payout_cursor: u32,
    pub payout_done_count: u32,
    pub held: i128,
    pub payout_liability: i128,
    pub payout_amount: i128,
    pub refund_liability: i128,
    pub outstanding_liability: i128,
    pub lifecycle: Lifecycle,
    pub round_funded: bool,
    pub election_id: u32,
    pub election_open: bool,
    pub failure_review_id: u32,
    pub failure_review_open: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Contribution {
    pub member: Address,
    pub amount: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PayoutRecord {
    pub round: u32,
    pub index: u32,
    pub recipient: Address,
    pub amount: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RefundEntitlement {
    pub member: Address,
    pub amount: i128,
    pub claimed: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Election {
    pub election_id: u32,
    pub open: bool,
    pub candidate: Address,
    pub candidate_votes: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FailureReview {
    pub review_id: u32,
    pub open: bool,
    pub members: Vec<Address>,
    pub confirmations: Vec<Address>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum InstanceKey {
    State,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum DataKey {
    Pot(String),
    UsedPotId(String),
    ContributionId(String, u32),
    MemberContribution(String, u32, Address),
    MemberTotal(String, Address),
    Contribution(String, u32, Address),
    ContributionIds(String),
    Payout(String, u32),
    Refund(String, Address),
    Election(String, u32),
    ElectionVote(String, u32, Address),
    Failure(String, u32),
    FailureVote(String, u32, Address),
    ExitRequest(String, Address),
    Invitation(String, Address),
    PendingInvitations(String),
    ElectionCandidate(String, u32, Address),
}

#[contract]
pub struct GTPotContract;

#[contractimpl]
impl GTPotContract {
    pub fn initialize(
        env: Env,
        initializer: Address,
        network: Network,
        sac: Address,
    ) -> Result<(), GTPotError> {
        initializer.require_auth();
        if env.storage().instance().has(&InstanceKey::State) {
            return Err(GTPotError::AlreadyInitialized);
        }
        if sac == env.current_contract_address() {
            return Err(GTPotError::InvalidSAC);
        }
        let actual_network = actual_network(&env)?;
        if actual_network != network {
            return Err(GTPotError::InvalidNetwork);
        }
        let expected = match network {
            Network::Testnet => "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
            Network::Mainnet => "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA",
            Network::Futurenet => "CB64D3G7SM2RTH6JSGG34DDTFTQ5CFDKVDZJZSODMCX4NJ2HV2KN7OHT",
        };
        let expected = Address::from_string(&String::from_str(&env, expected));
        if sac != expected {
            return Err(GTPotError::InvalidSAC);
        }
        // On-chain validation can prove only that the address implements the SAC
        // token interface. Native XLM SAC provenance is deployment/network
        // verification and cannot be inferred from a contract address alone.
        let _ = token::Client::new(&env, &sac).balance(&env.current_contract_address());
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        env.storage().instance().set(
            &InstanceKey::State,
            &State {
                initializer,
                network,
                sac,
                aggregate_held: 0,
                aggregate_owed: 0,
            },
        );
        Ok(())
    }

    pub fn create_pot(
        env: Env,
        pot_id: String,
        name: String,
        fixed_contribution: i128,
        configured_target: u32,
        creator: Address,
    ) -> Result<(), GTPotError> {
        creator.require_auth();
        let _ = get_state(&env)?;
        if name.len() == 0 || name.len() > MAX_NAME_LENGTH {
            return Err(GTPotError::InvalidName);
        }
        if fixed_contribution < MIN_CONTRIBUTION {
            return Err(GTPotError::InvalidAmount);
        }
        if configured_target < MIN_MEMBERS || configured_target > MAX_MEMBERS {
            return Err(GTPotError::InvalidMemberCount);
        }
        if !valid_pot_id(&pot_id) {
            return Err(GTPotError::InvalidPotId);
        }
        let used = DataKey::UsedPotId(pot_id.clone());
        if env.storage().persistent().has(&used) {
            return Err(GTPotError::PotAlreadyExists);
        }
        let mut members = Vec::new(&env);
        members.push_back(creator.clone());
        let pot = Pot {
            pot_id: pot_id.clone(),
            name,
            creator: creator.clone(),
            curator: creator,
            members,
            active_count: 1,
            target_count: configured_target,
            fixed_contribution,
            round: 0,
            contribution_count: 0,
            payout_cursor: 0,
            payout_done_count: 0,
            held: 0,
            payout_liability: 0,
            payout_amount: 0,
            refund_liability: 0,
            outstanding_liability: 0,
            lifecycle: Lifecycle::AwaitingMembers,
            round_funded: false,
            election_id: 0,
            election_open: false,
            failure_review_id: 0,
            failure_review_open: false,
        };
        env.storage().persistent().set(&used, &true);
        env.storage()
            .persistent()
            .extend_ttl(&used, TTL_THRESHOLD, TTL_EXTEND_TO);
        env.storage()
            .persistent()
            .set(&DataKey::Pot(pot_id.clone()), &pot);
        env.storage().persistent().extend_ttl(
            &DataKey::Pot(pot_id.clone()),
            TTL_THRESHOLD,
            TTL_EXTEND_TO,
        );
        Ok(())
    }

    pub fn invite_member(
        env: Env,
        pot_id: String,
        actor: Address,
        invitee: Address,
    ) -> Result<(), GTPotError> {
        actor.require_auth();
        let pot = get_pot_record(&env, &pot_id)?;
        authorize_creator_or_curator(&pot, &actor)?;
        if pot.election_open || pot.failure_review_open {
            return Err(GTPotError::InvalidLifecycle);
        }
        if pot.lifecycle != Lifecycle::AwaitingMembers && pot.lifecycle != Lifecycle::Ready {
            return Err(GTPotError::InvalidLifecycle);
        }
        if pot.election_open || pot.failure_review_open {
            return Err(GTPotError::InvalidLifecycle);
        }
        if pot.active_count >= pot.target_count {
            return Err(GTPotError::InvalidMemberCount);
        }
        if contains_address(&pot.members, &invitee) {
            return Err(GTPotError::AlreadyMember);
        }
        let invitation_key = DataKey::Invitation(pot_id.clone(), invitee.clone());
        if env.storage().persistent().has(&invitation_key) {
            return Err(GTPotError::AlreadyMember);
        }
        let invitations_key = DataKey::PendingInvitations(pot_id.clone());
        let mut invitations: Vec<Address> = env
            .storage()
            .persistent()
            .get(&invitations_key)
            .unwrap_or(Vec::new(&env));
        for i in 0..invitations.len() {
            if invitations.get_unchecked(i) == invitee {
                return Err(GTPotError::AlreadyMember);
            }
        }
        if checked_u32_add(checked_u32_add(pot.active_count, invitations.len())?, 1)?
            > pot.target_count
        {
            return Err(GTPotError::InvalidMemberCount);
        }
        env.storage().persistent().set(&invitation_key, &true);
        env.storage()
            .persistent()
            .extend_ttl(&invitation_key, TTL_THRESHOLD, TTL_EXTEND_TO);
        invitations.push_back(invitee);
        env.storage()
            .persistent()
            .set(&invitations_key, &invitations);
        env.storage()
            .persistent()
            .extend_ttl(&invitations_key, TTL_THRESHOLD, TTL_EXTEND_TO);
        Ok(())
    }

    pub fn revoke_invitation(
        env: Env,
        pot_id: String,
        actor: Address,
        invitee: Address,
    ) -> Result<(), GTPotError> {
        actor.require_auth();
        let pot = get_pot_record(&env, &pot_id)?;
        authorize_creator_or_curator(&pot, &actor)?;
        if pot.lifecycle != Lifecycle::AwaitingMembers && pot.lifecycle != Lifecycle::Ready {
            return Err(GTPotError::InvalidLifecycle);
        }
        let key = DataKey::Invitation(pot_id.clone(), invitee.clone());
        if !env.storage().persistent().has(&key) {
            return Err(GTPotError::UnknownPot);
        }
        env.storage().persistent().remove(&key);
        let invitations_key = DataKey::PendingInvitations(pot_id.clone());
        let invitations: Vec<Address> = env
            .storage()
            .persistent()
            .get(&invitations_key)
            .unwrap_or(Vec::new(&env));
        let mut remaining = Vec::new(&env);
        for i in 0..invitations.len() {
            let pending = invitations.get_unchecked(i);
            if pending != invitee {
                remaining.push_back(pending);
            }
        }
        env.storage().persistent().set(&invitations_key, &remaining);
        env.storage()
            .persistent()
            .extend_ttl(&invitations_key, TTL_THRESHOLD, TTL_EXTEND_TO);
        Ok(())
    }

    pub fn join_pot(env: Env, pot_id: String, invitee: Address) -> Result<u32, GTPotError> {
        invitee.require_auth();
        let mut pot = get_pot_record(&env, &pot_id)?;
        if pot.lifecycle != Lifecycle::AwaitingMembers && pot.lifecycle != Lifecycle::Ready {
            return Err(GTPotError::InvalidLifecycle);
        }
        if pot.election_open || pot.failure_review_open {
            return Err(GTPotError::InvalidLifecycle);
        }
        if pot.active_count >= pot.target_count {
            return Err(GTPotError::InvalidMemberCount);
        }
        if contains_address(&pot.members, &invitee) {
            return Err(GTPotError::AlreadyMember);
        }
        let invitation_key = DataKey::Invitation(pot_id.clone(), invitee.clone());
        if !env.storage().persistent().has(&invitation_key) {
            return Err(GTPotError::UnknownPot);
        }
        pot.members.push_back(invitee.clone());
        pot.active_count = checked_u32_add(pot.active_count, 1)?;
        env.storage().persistent().remove(&invitation_key);
        let invitations_key = DataKey::PendingInvitations(pot_id.clone());
        let invitations: Vec<Address> = env
            .storage()
            .persistent()
            .get(&invitations_key)
            .unwrap_or(Vec::new(&env));
        let mut remaining = Vec::new(&env);
        for i in 0..invitations.len() {
            let pending = invitations.get_unchecked(i);
            if pending != invitee.clone() {
                remaining.push_back(pending);
            }
        }
        env.storage().persistent().set(&invitations_key, &remaining);
        env.storage()
            .persistent()
            .extend_ttl(&invitations_key, TTL_THRESHOLD, TTL_EXTEND_TO);
        if pot.active_count == pot.target_count {
            pot.lifecycle = Lifecycle::Ready;
        } else {
            pot.lifecycle = Lifecycle::AwaitingMembers;
        }
        env.storage().persistent().set(&DataKey::Pot(pot_id), &pot);
        Ok(pot.active_count)
    }

    pub fn start_round(env: Env, pot_id: String, actor: Address) -> Result<u32, GTPotError> {
        actor.require_auth();
        let mut pot = get_pot_record(&env, &pot_id)?;
        authorize_creator_or_curator(&pot, &actor)?;
        if pot.election_open || pot.failure_review_open {
            return Err(GTPotError::InvalidLifecycle);
        }
        if pot.election_open || pot.failure_review_open {
            return Err(GTPotError::InvalidLifecycle);
        }
        if pot.active_count != pot.target_count {
            return Err(GTPotError::InvalidMemberCount);
        }
        if pot.lifecycle != Lifecycle::Ready && pot.lifecycle != Lifecycle::BetweenRounds {
            return Err(GTPotError::InvalidLifecycle);
        }
        if pot.round >= pot.active_count || pot.round >= MAX_MEMBERS {
            return Err(GTPotError::PayoutComplete);
        }
        pot.round = checked_u32_add(pot.round, 1)?;
        pot.contribution_count = 0;
        pot.round_funded = false;
        pot.payout_liability = 0;
        pot.payout_amount = 0;
        pot.lifecycle = Lifecycle::Collecting;
        env.storage().persistent().set(&DataKey::Pot(pot_id), &pot);
        Ok(pot.round)
    }

    pub fn contribute(
        env: Env,
        pot_id: String,
        member: Address,
        amount: i128,
        contribution_id: u32,
    ) -> Result<(), GTPotError> {
        member.require_auth();
        if contribution_id == 0 {
            return Err(GTPotError::InvalidContributionId);
        }
        let mut pot = get_pot_record(&env, &pot_id)?;
        if pot.election_open || pot.failure_review_open {
            return Err(GTPotError::InvalidLifecycle);
        }
        if pot.lifecycle != Lifecycle::Collecting {
            return Err(GTPotError::InvalidLifecycle);
        }
        if !contains_address(&pot.members, &member) {
            return Err(GTPotError::NotMember);
        }
        if amount != pot.fixed_contribution || amount < MIN_CONTRIBUTION {
            return Err(GTPotError::InvalidAmount);
        }
        let member_key = DataKey::MemberContribution(pot_id.clone(), pot.round, member.clone());
        if env.storage().persistent().has(&member_key) {
            return Err(GTPotError::MemberAlreadyContributed);
        }
        let replay_key = DataKey::Contribution(pot_id.clone(), pot.round, member.clone());
        if env.storage().persistent().has(&replay_key) {
            return Err(GTPotError::AlreadyContributed);
        }
        let contribution_id_key = DataKey::ContributionId(pot_id.clone(), contribution_id);
        if env.storage().persistent().has(&contribution_id_key) {
            return Err(GTPotError::AlreadyContributed);
        }
        let state = get_state(&env)?;
        token::Client::new(&env, &state.sac).transfer(
            &member,
            &env.current_contract_address(),
            &amount,
        );
        let total_key = DataKey::MemberTotal(pot_id.clone(), member.clone());
        let previous: i128 = env.storage().persistent().get(&total_key).unwrap_or(0);
        env.storage()
            .persistent()
            .set(&total_key, &checked_i128_add(previous, amount)?);
        env.storage().persistent().set(&member_key, &true);
        env.storage().persistent().set(&contribution_id_key, &true);
        let contribution_ids_key = DataKey::ContributionIds(pot_id.clone());
        let mut contribution_ids: Vec<u32> = env
            .storage()
            .persistent()
            .get(&contribution_ids_key)
            .unwrap_or(Vec::new(&env));
        if contribution_ids.len() >= MAX_CONTRIBUTION_RECORDS {
            return Err(GTPotError::InvalidContributionId);
        }
        contribution_ids.push_back(contribution_id);
        env.storage()
            .persistent()
            .set(&contribution_ids_key, &contribution_ids);
        env.storage()
            .persistent()
            .extend_ttl(&contribution_ids_key, TTL_THRESHOLD, TTL_EXTEND_TO);
        env.storage().persistent().set(
            &replay_key,
            &Contribution {
                member: member.clone(),
                amount,
            },
        );
        for key in [
            DataKey::MemberContribution(pot_id.clone(), pot.round, member.clone()),
            DataKey::MemberTotal(pot_id.clone(), member.clone()),
            DataKey::ContributionId(pot_id.clone(), contribution_id),
            DataKey::Contribution(pot_id.clone(), pot.round, member.clone()),
        ] {
            env.storage()
                .persistent()
                .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        }
        pot.contribution_count = checked_u32_add(pot.contribution_count, 1)?;
        pot.held = checked_i128_add(pot.held, amount)?;
        if pot.contribution_count == pot.active_count {
            pot.round_funded = true;
            pot.payout_liability =
                checked_i128_mul(pot.fixed_contribution, pot.active_count as i128)?;
            pot.payout_amount = pot.payout_liability;
            pot.lifecycle = Lifecycle::PayoutReady;
        }
        pot.outstanding_liability = checked_i128_add(pot.payout_liability, pot.refund_liability)?;
        let mut state = state;
        state.aggregate_held = checked_i128_add(state.aggregate_held, amount)?;
        state.aggregate_owed = checked_i128_add(state.aggregate_owed, pot.payout_liability)?;
        env.storage().persistent().set(&DataKey::Pot(pot_id), &pot);
        env.storage().instance().set(&InstanceKey::State, &state);
        check_accounting(&env, &state, &pot)?;
        Ok(())
    }

    pub fn execute_payout(env: Env, pot_id: String) -> Result<i128, GTPotError> {
        let mut pot = get_pot_record(&env, &pot_id)?;
        if pot.lifecycle != Lifecycle::PayoutReady || !pot.round_funded {
            return Err(GTPotError::RoundNotFunded);
        }
        if pot.payout_done_count >= pot.active_count {
            return Err(GTPotError::PayoutComplete);
        }
        if pot.round > pot.active_count || pot.round > MAX_MEMBERS {
            return Err(GTPotError::PayoutComplete);
        }
        if pot.payout_cursor >= pot.active_count {
            return Err(GTPotError::PayoutComplete);
        }
        let recipient = pot
            .members
            .get(pot.payout_cursor)
            .ok_or(GTPotError::NotMember)?;
        let amount = checked_i128_mul(pot.fixed_contribution, pot.active_count as i128)?;
        if pot.held < amount {
            return Err(GTPotError::InsufficientFunds);
        }
        let mut state = get_state(&env)?;
        if token::Client::new(&env, &state.sac).balance(&env.current_contract_address()) < amount {
            return Err(GTPotError::InsufficientActualBalance);
        }
        token::Client::new(&env, &state.sac).transfer(
            &env.current_contract_address(),
            &recipient,
            &amount,
        );
        pot.held = checked_i128_sub(pot.held, amount)?;
        pot.payout_liability = 0;
        pot.payout_amount = 0;
        pot.outstanding_liability = pot.refund_liability;
        pot.payout_done_count = checked_u32_add(pot.payout_done_count, 1)?;
        pot.payout_cursor = (pot.payout_cursor + 1) % pot.active_count;
        pot.round_funded = false;
        pot.lifecycle = if pot.payout_done_count == pot.active_count {
            Lifecycle::Completed
        } else {
            Lifecycle::BetweenRounds
        };
        state.aggregate_held = checked_i128_sub(state.aggregate_held, amount)?;
        state.aggregate_owed = checked_i128_sub(state.aggregate_owed, amount)?;
        env.storage().persistent().set(
            &DataKey::Payout(pot_id.clone(), pot.payout_done_count),
            &PayoutRecord {
                round: pot.round,
                index: pot.payout_done_count,
                recipient: recipient.clone(),
                amount,
            },
        );
        env.storage().persistent().set(&DataKey::Pot(pot_id), &pot);
        env.storage().instance().set(&InstanceKey::State, &state);
        check_accounting(&env, &state, &pot)?;
        Ok(amount)
    }

    pub fn request_exit(env: Env, pot_id: String, member: Address) -> Result<(), GTPotError> {
        member.require_auth();
        let pot = get_pot_record(&env, &pot_id)?;
        if !contains_address(&pot.members, &member) {
            return Err(GTPotError::NotMember);
        }
        if pot.failure_review_open || pot.election_open {
            return Err(GTPotError::InvalidLifecycle);
        }
        if pot.payout_done_count == 0 || pot.lifecycle == Lifecycle::Completed {
            // Allowed before first payout or after full cycle.
        } else {
            return Err(GTPotError::InvalidLifecycle);
        }
        let key = DataKey::ExitRequest(pot_id, member);
        if env.storage().persistent().has(&key) {
            return Err(GTPotError::AlreadyExited);
        }
        env.storage().persistent().set(&key, &true);
        Ok(())
    }

    pub fn approve_exit(
        env: Env,
        pot_id: String,
        actor: Address,
        member: Address,
    ) -> Result<(), GTPotError> {
        actor.require_auth();
        let mut pot = get_pot_record(&env, &pot_id)?;
        authorize_creator_or_curator(&pot, &actor)?;
        if pot.creator == member || pot.curator == member {
            if pot.payout_done_count == 0 {
                return Err(GTPotError::CreatorCuratorExitBlocked);
            }
        }
        let key = DataKey::ExitRequest(pot_id.clone(), member.clone());
        if !env.storage().persistent().has(&key) {
            return Err(GTPotError::ExitRequestMissing);
        }
        if !contains_address(&pot.members, &member) {
            return Err(GTPotError::NotMember);
        }

        if pot.payout_done_count == 0 {
            if pot.active_count <= MIN_MEMBERS {
                return Err(GTPotError::ExitBelowMinimum);
            }
            let total_key = DataKey::MemberTotal(pot_id.clone(), member.clone());
            let amount: i128 = env.storage().persistent().get(&total_key).unwrap_or(0);
            let mut state = get_state(&env)?;
            if pot.held < amount {
                return Err(GTPotError::InsufficientFunds);
            }
            let old_payout_liability = pot.payout_liability;
            let old_refund_liability = pot.refund_liability;
            if amount > 0 {
                token::Client::new(&env, &state.sac).transfer(
                    &env.current_contract_address(),
                    &member,
                    &amount,
                );
            }
            pot.held = checked_i128_sub(pot.held, amount)?;
            pot.active_count -= 1;
            pot.target_count -= 1;
            remove_address(&mut pot.members, &member);
            if pot.lifecycle == Lifecycle::Collecting || pot.lifecycle == Lifecycle::PayoutReady {
                let mut funded_count = 0u32;
                for i in 0..pot.members.len() {
                    let remaining_member = pot.members.get_unchecked(i);
                    let member_key =
                        DataKey::MemberContribution(pot_id.clone(), pot.round, remaining_member);
                    if env.storage().persistent().has(&member_key) {
                        funded_count = checked_u32_add(funded_count, 1)?;
                    }
                }
                pot.contribution_count = funded_count;
                if funded_count == pot.active_count {
                    pot.round_funded = true;
                    pot.payout_liability =
                        checked_i128_mul(pot.fixed_contribution, pot.active_count as i128)?;
                    pot.payout_amount = pot.payout_liability;
                    pot.lifecycle = Lifecycle::PayoutReady;
                } else {
                    pot.round_funded = false;
                    pot.payout_liability = 0;
                    pot.payout_amount = 0;
                    pot.lifecycle = Lifecycle::Collecting;
                }
            } else {
                pot.contribution_count = 0;
                pot.round_funded = false;
                pot.payout_liability = 0;
                pot.payout_amount = 0;
                pot.lifecycle = if pot.active_count == pot.target_count {
                    Lifecycle::Ready
                } else {
                    Lifecycle::AwaitingMembers
                };
            }
            pot.outstanding_liability =
                checked_i128_add(pot.payout_liability, pot.refund_liability)?;
            state.aggregate_held = checked_i128_sub(state.aggregate_held, amount)?;
            state.aggregate_owed = checked_i128_sub(state.aggregate_owed, old_payout_liability)?;
            state.aggregate_owed = checked_i128_sub(state.aggregate_owed, old_refund_liability)?;
            state.aggregate_owed = checked_i128_add(state.aggregate_owed, pot.payout_liability)?;
            state.aggregate_owed = checked_i128_add(state.aggregate_owed, pot.refund_liability)?;
            check_accounting(&env, &state, &pot)?;
            env.storage().instance().set(&InstanceKey::State, &state);
        } else {
            remove_address(&mut pot.members, &member);
            pot.active_count -= 1;
        }
        env.storage().persistent().remove(&key);
        env.storage().persistent().set(&DataKey::Pot(pot_id), &pot);
        Ok(())
    }

    pub fn start_election(env: Env, pot_id: String, initiator: Address) -> Result<u32, GTPotError> {
        initiator.require_auth();
        let mut pot = get_pot_record(&env, &pot_id)?;
        if !contains_address(&pot.members, &initiator) {
            return Err(GTPotError::NotMember);
        }
        if pot.failure_review_open {
            return Err(GTPotError::FailureReviewOpen);
        }
        if pot.election_open {
            return Err(GTPotError::ElectionOpen);
        }
        pot.election_id = checked_u32_add(pot.election_id, 1)?;
        pot.election_open = true;
        env.storage().persistent().set(
            &DataKey::Election(pot_id.clone(), pot.election_id),
            &Election {
                election_id: pot.election_id,
                open: true,
                candidate: initiator,
                candidate_votes: 0,
            },
        );
        env.storage().persistent().set(&DataKey::Pot(pot_id), &pot);
        Ok(pot.election_id)
    }

    pub fn vote_curator(
        env: Env,
        pot_id: String,
        election_id: u32,
        voter: Address,
        candidate: Address,
    ) -> Result<(), GTPotError> {
        voter.require_auth();
        let mut pot = get_pot_record(&env, &pot_id)?;
        if !contains_address(&pot.members, &voter) || !contains_address(&pot.members, &candidate) {
            return Err(GTPotError::InvalidCandidate);
        }
        if !pot.election_open || pot.election_id != election_id {
            return Err(GTPotError::ElectionClosed);
        }
        let vote_key = DataKey::ElectionVote(pot_id.clone(), election_id, voter);
        if env.storage().persistent().has(&vote_key) {
            return Err(GTPotError::AlreadyVoted);
        }
        env.storage().persistent().set(&vote_key, &true);
        let candidate_key =
            DataKey::ElectionCandidate(pot_id.clone(), election_id, candidate.clone());
        let candidate_votes: u32 = env.storage().persistent().get(&candidate_key).unwrap_or(0);
        let candidate_votes = checked_u32_add(candidate_votes, 1)?;
        env.storage()
            .persistent()
            .set(&candidate_key, &candidate_votes);
        let mut election: Election = env
            .storage()
            .persistent()
            .get(&DataKey::Election(pot_id.clone(), election_id))
            .ok_or(GTPotError::ElectionClosed)?;
        election.candidate = candidate.clone();
        election.candidate_votes = candidate_votes;
        if candidate_votes >= 3 {
            election.open = false;
            pot.curator = candidate;
            pot.election_open = false;
        }
        env.storage()
            .persistent()
            .set(&DataKey::Election(pot_id.clone(), election_id), &election);
        env.storage().persistent().set(&DataKey::Pot(pot_id), &pot);
        Ok(())
    }

    pub fn propose_failure(
        env: Env,
        pot_id: String,
        initiator: Address,
    ) -> Result<u32, GTPotError> {
        initiator.require_auth();
        let mut pot = get_pot_record(&env, &pot_id)?;
        if pot.payout_done_count != 0 {
            return Err(GTPotError::PayoutAlreadyOccurred);
        }
        if pot.held <= 0 {
            return Err(GTPotError::InsufficientFunds);
        }
        if pot.election_open {
            return Err(GTPotError::ElectionOpen);
        }
        if pot.failure_review_open {
            return Err(GTPotError::FailureReviewOpen);
        }
        if !contains_address(&pot.members, &initiator) {
            return Err(GTPotError::NotMember);
        }
        pot.failure_review_id = checked_u32_add(pot.failure_review_id, 1)?;
        pot.failure_review_open = true;
        pot.lifecycle = Lifecycle::FailureReview;
        let review = FailureReview {
            review_id: pot.failure_review_id,
            open: true,
            members: pot.members.clone(),
            confirmations: Vec::new(&env),
        };
        env.storage().persistent().set(
            &DataKey::Failure(pot_id.clone(), pot.failure_review_id),
            &review,
        );
        env.storage().persistent().set(&DataKey::Pot(pot_id), &pot);
        Ok(pot.failure_review_id)
    }

    pub fn confirm_failure(
        env: Env,
        pot_id: String,
        review_id: u32,
        member: Address,
    ) -> Result<(), GTPotError> {
        member.require_auth();
        let mut pot = get_pot_record(&env, &pot_id)?;
        if pot.payout_done_count != 0 {
            return Err(GTPotError::PayoutAlreadyOccurred);
        }
        let mut review: FailureReview = env
            .storage()
            .persistent()
            .get(&DataKey::Failure(pot_id.clone(), review_id))
            .ok_or(GTPotError::NoActiveFailureReview)?;
        if !review.open {
            return Err(GTPotError::FailureReviewClosed);
        }
        if !contains_address(&review.members, &member) {
            return Err(GTPotError::NotMember);
        }
        let vote_key = DataKey::FailureVote(pot_id.clone(), review_id, member.clone());
        if env.storage().persistent().has(&vote_key) {
            return Err(GTPotError::AlreadyConfirmed);
        }
        env.storage().persistent().set(&vote_key, &true);
        review.confirmations.push_back(member);
        if review.confirmations.len() == review.members.len() {
            review.open = false;
            pot.failure_review_open = false;
            pot.lifecycle = Lifecycle::RefundInProgress;
            let mut state = get_state(&env)?;
            let old_payout_liability = pot.payout_liability;
            let old_refund_liability = pot.refund_liability;
            pot.payout_liability = 0;
            pot.payout_amount = 0;
            pot.round_funded = false;
            for i in 0..review.members.len() {
                let member = review.members.get_unchecked(i);
                let total_key = DataKey::MemberTotal(pot_id.clone(), member.clone());
                let amount: i128 = env.storage().persistent().get(&total_key).unwrap_or(0);
                if amount > 0 {
                    env.storage().persistent().set(
                        &DataKey::Refund(pot_id.clone(), member.clone()),
                        &RefundEntitlement {
                            member,
                            amount,
                            claimed: false,
                        },
                    );
                    pot.refund_liability = checked_i128_add(pot.refund_liability, amount)?;
                }
            }
            pot.outstanding_liability =
                checked_i128_add(pot.payout_liability, pot.refund_liability)?;
            state.aggregate_owed = checked_i128_sub(state.aggregate_owed, old_payout_liability)?;
            state.aggregate_owed = checked_i128_sub(state.aggregate_owed, old_refund_liability)?;
            state.aggregate_owed = checked_i128_add(state.aggregate_owed, pot.refund_liability)?;
            check_accounting(&env, &state, &pot)?;
            env.storage().instance().set(&InstanceKey::State, &state);
        }
        env.storage()
            .persistent()
            .set(&DataKey::Failure(pot_id.clone(), review_id), &review);
        env.storage().persistent().set(&DataKey::Pot(pot_id), &pot);
        Ok(())
    }

    pub fn claim_refund(env: Env, pot_id: String, member: Address) -> Result<i128, GTPotError> {
        member.require_auth();
        let mut pot = get_pot_record(&env, &pot_id)?;
        if pot.payout_done_count != 0 && pot.lifecycle == Lifecycle::RefundInProgress {
            return Err(GTPotError::PayoutAlreadyOccurred);
        }
        let key = DataKey::Refund(pot_id.clone(), member.clone());
        let mut entitlement: RefundEntitlement = env
            .storage()
            .persistent()
            .get(&key)
            .ok_or(GTPotError::RefundMissing)?;
        if entitlement.claimed {
            return Err(GTPotError::RefundAlreadyClaimed);
        }
        if pot.held < entitlement.amount || pot.refund_liability < entitlement.amount {
            return Err(GTPotError::InsufficientFunds);
        }
        let mut state = get_state(&env)?;
        if token::Client::new(&env, &state.sac).balance(&env.current_contract_address())
            < entitlement.amount
        {
            return Err(GTPotError::InsufficientActualBalance);
        }
        token::Client::new(&env, &state.sac).transfer(
            &env.current_contract_address(),
            &member,
            &entitlement.amount,
        );
        entitlement.claimed = true;
        env.storage().persistent().set(&key, &entitlement);
        pot.held = checked_i128_sub(pot.held, entitlement.amount)?;
        pot.refund_liability = checked_i128_sub(pot.refund_liability, entitlement.amount)?;
        pot.outstanding_liability = checked_i128_add(pot.payout_liability, pot.refund_liability)?;
        state.aggregate_held = checked_i128_sub(state.aggregate_held, entitlement.amount)?;
        state.aggregate_owed = checked_i128_sub(state.aggregate_owed, entitlement.amount)?;
        if pot.refund_liability == 0 {
            pot.lifecycle = if pot.lifecycle == Lifecycle::BurnRefundInProgress {
                Lifecycle::Burned
            } else {
                Lifecycle::FailedRefunded
            };
        }
        env.storage().persistent().set(&DataKey::Pot(pot_id), &pot);
        env.storage().instance().set(&InstanceKey::State, &state);
        check_accounting(&env, &state, &pot)?;
        Ok(entitlement.amount)
    }

    pub fn burn_pot(env: Env, pot_id: String, actor: Address) -> Result<(), GTPotError> {
        actor.require_auth();
        let mut pot = get_pot_record(&env, &pot_id)?;
        authorize_creator_or_curator(&pot, &actor)?;
        if pot.lifecycle == Lifecycle::Completed {
            pot.lifecycle = Lifecycle::Burned;
            env.storage().persistent().set(&DataKey::Pot(pot_id), &pot);
            return Ok(());
        }
        if pot.lifecycle == Lifecycle::Burned
            || pot.lifecycle == Lifecycle::FailedRefunded
            || pot.failure_review_open
            || pot.election_open
        {
            return Err(GTPotError::BurnNotEligible);
        }
        if pot.payout_done_count != 0 {
            return Err(GTPotError::BurnNotEligible);
        }
        if pot.lifecycle == Lifecycle::PayoutReady {
            return Err(GTPotError::BurnNotEligible);
        }
        pot.lifecycle = Lifecycle::BurnRefundInProgress;
        let mut total_refund = 0i128;
        for i in 0..pot.members.len() {
            let member = pot.members.get_unchecked(i);
            let total_key = DataKey::MemberTotal(pot_id.clone(), member.clone());
            let amount: i128 = env.storage().persistent().get(&total_key).unwrap_or(0);
            if amount > 0 {
                env.storage().persistent().set(
                    &DataKey::Refund(pot_id.clone(), member.clone()),
                    &RefundEntitlement {
                        member,
                        amount,
                        claimed: false,
                    },
                );
                total_refund = checked_i128_add(total_refund, amount)?;
            }
        }
        pot.refund_liability = total_refund;
        pot.outstanding_liability = checked_i128_add(pot.payout_liability, total_refund)?;
        if pot.held < pot.outstanding_liability {
            return Err(GTPotError::InsufficientFunds);
        }
        if total_refund == 0 {
            pot.lifecycle = Lifecycle::Burned;
            pot.refund_liability = 0;
            pot.outstanding_liability = 0;
        } else {
            let mut state = get_state(&env)?;
            state.aggregate_owed = checked_i128_add(state.aggregate_owed, total_refund)?;
            check_accounting(&env, &state, &pot)?;
            env.storage().instance().set(&InstanceKey::State, &state);
        }
        env.storage().persistent().set(&DataKey::Pot(pot_id), &pot);
        Ok(())
    }

    pub fn get_pot(env: Env, pot_id: String) -> Result<Pot, GTPotError> {
        get_pot_record(&env, &pot_id)
    }
    pub fn get_refund(
        env: Env,
        pot_id: String,
        member: Address,
    ) -> Result<RefundEntitlement, GTPotError> {
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
        let key = DataKey::Refund(pot_id.clone(), member.clone());
        if env.storage().persistent().has(&key) {
            env.storage()
                .persistent()
                .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        }
        env.storage()
            .persistent()
            .get(&key)
            .ok_or(GTPotError::RefundMissing)
    }
}

fn get_state(env: &Env) -> Result<State, GTPotError> {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
    env.storage()
        .instance()
        .get(&InstanceKey::State)
        .ok_or(GTPotError::NotInitialized)
}

fn get_pot_record(env: &Env, pot_id: &String) -> Result<Pot, GTPotError> {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
    env.storage().persistent().extend_ttl(
        &DataKey::Pot(pot_id.clone()),
        TTL_THRESHOLD,
        TTL_EXTEND_TO,
    );
    env.storage().persistent().extend_ttl(
        &DataKey::UsedPotId(pot_id.clone()),
        TTL_THRESHOLD,
        TTL_EXTEND_TO,
    );
    let pot = env
        .storage()
        .persistent()
        .get(&DataKey::Pot(pot_id.clone()))
        .ok_or(GTPotError::UnknownPot)?;
    renew_pot_associated_records(env, pot_id, &pot);
    Ok(pot)
}

fn renew_pot_associated_records(env: &Env, pot_id: &String, pot: &Pot) {
    let pending_key = DataKey::PendingInvitations(pot_id.clone());
    if env.storage().persistent().has(&pending_key) {
        env.storage()
            .persistent()
            .extend_ttl(&pending_key, TTL_THRESHOLD, TTL_EXTEND_TO);
        let invitations: Vec<Address> = env
            .storage()
            .persistent()
            .get(&pending_key)
            .unwrap_or(Vec::new(env));
        let mut live_invitations = Vec::new(env);
        for i in 0..invitations.len() {
            let invitee = invitations.get_unchecked(i);
            let invitation_key = DataKey::Invitation(pot_id.clone(), invitee.clone());
            if env.storage().persistent().has(&invitation_key) {
                env.storage().persistent().extend_ttl(
                    &invitation_key,
                    TTL_THRESHOLD,
                    TTL_EXTEND_TO,
                );
                live_invitations.push_back(invitee);
            }
        }
        env.storage()
            .persistent()
            .set(&pending_key, &live_invitations);
        env.storage()
            .persistent()
            .extend_ttl(&pending_key, TTL_THRESHOLD, TTL_EXTEND_TO);
    }
    for i in 0..pot.members.len() {
        let member = pot.members.get_unchecked(i);
        for key in [
            DataKey::MemberTotal(pot_id.clone(), member.clone()),
            DataKey::MemberContribution(pot_id.clone(), pot.round, member.clone()),
            DataKey::Contribution(pot_id.clone(), pot.round, member.clone()),
            DataKey::Refund(pot_id.clone(), member.clone()),
            DataKey::ExitRequest(pot_id.clone(), member.clone()),
        ] {
            if env.storage().persistent().has(&key) {
                env.storage()
                    .persistent()
                    .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
            }
        }
    }

    let mut historical_round = 1u32;
    while historical_round <= pot.round {
        for i in 0..pot.members.len() {
            let member = pot.members.get_unchecked(i);
            let keys = [
                DataKey::MemberContribution(pot_id.clone(), historical_round, member.clone()),
                DataKey::Contribution(pot_id.clone(), historical_round, member.clone()),
            ];
            for key in keys {
                if env.storage().persistent().has(&key) {
                    env.storage()
                        .persistent()
                        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
                }
            }
        }
        historical_round = historical_round.saturating_add(1);
    }

    let contribution_ids_key = DataKey::ContributionIds(pot_id.clone());
    if env.storage().persistent().has(&contribution_ids_key) {
        env.storage()
            .persistent()
            .extend_ttl(&contribution_ids_key, TTL_THRESHOLD, TTL_EXTEND_TO);
        let contribution_ids: Vec<u32> = env
            .storage()
            .persistent()
            .get(&contribution_ids_key)
            .unwrap_or(Vec::new(env));
        for i in 0..contribution_ids.len() {
            let contribution_id = contribution_ids.get_unchecked(i);
            let key = DataKey::ContributionId(pot_id.clone(), contribution_id);
            if env.storage().persistent().has(&key) {
                env.storage()
                    .persistent()
                    .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
            }
        }
    }

    let mut payout_index = 1u32;
    while payout_index <= pot.payout_done_count {
        let key = DataKey::Payout(pot_id.clone(), payout_index);
        if env.storage().persistent().has(&key) {
            env.storage()
                .persistent()
                .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
        }
        payout_index = payout_index.saturating_add(1);
    }

    if pot.election_id != 0 {
        let election_key = DataKey::Election(pot_id.clone(), pot.election_id);
        if env.storage().persistent().has(&election_key) {
            env.storage()
                .persistent()
                .extend_ttl(&election_key, TTL_THRESHOLD, TTL_EXTEND_TO);
        }
        for i in 0..pot.members.len() {
            let member = pot.members.get_unchecked(i);
            let key = DataKey::ElectionVote(pot_id.clone(), pot.election_id, member.clone());
            if env.storage().persistent().has(&key) {
                env.storage()
                    .persistent()
                    .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
            }
        }
    }

    if pot.failure_review_id != 0 {
        let failure_key = DataKey::Failure(pot_id.clone(), pot.failure_review_id);
        if env.storage().persistent().has(&failure_key) {
            env.storage()
                .persistent()
                .extend_ttl(&failure_key, TTL_THRESHOLD, TTL_EXTEND_TO);
        }
        for i in 0..pot.members.len() {
            let member = pot.members.get_unchecked(i);
            let key = DataKey::FailureVote(pot_id.clone(), pot.failure_review_id, member.clone());
            if env.storage().persistent().has(&key) {
                env.storage()
                    .persistent()
                    .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
            }
        }
    }
}

fn actual_network(env: &Env) -> Result<Network, GTPotError> {
    let id = env.ledger().network_id();
    if id
        == BytesN::from_array(
            env,
            &[
                0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03,
                0xdd, 0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf,
                0x28, 0xec, 0xd4, 0x72,
            ],
        )
    {
        return Ok(Network::Testnet);
    }
    if id
        == BytesN::from_array(
            env,
            &[
                0x7a, 0xc3, 0x39, 0x97, 0x54, 0x4e, 0x31, 0x75, 0xd2, 0x66, 0xbd, 0x02, 0x24, 0x39,
                0xb2, 0x2c, 0xdb, 0x16, 0x50, 0x8c, 0x01, 0x16, 0x3f, 0x26, 0xe5, 0xcb, 0x2a, 0x3e,
                0x10, 0x45, 0xa9, 0x79,
            ],
        )
    {
        return Ok(Network::Mainnet);
    }
    if id
        == BytesN::from_array(
            env,
            &[
                0xa3, 0xa1, 0xc6, 0xa7, 0x82, 0x86, 0x71, 0x3e, 0x29, 0xbe, 0x0e, 0x97, 0x85, 0x67,
                0x0f, 0xa8, 0x38, 0xd1, 0x39, 0x17, 0xcd, 0x8e, 0xae, 0xb4, 0xa3, 0x57, 0x9f, 0xf1,
                0xde, 0xbc, 0x7f, 0xd5,
            ],
        )
    {
        return Ok(Network::Futurenet);
    }
    Err(GTPotError::InvalidNetwork)
}

fn authorize_creator_or_curator(pot: &Pot, actor: &Address) -> Result<(), GTPotError> {
    if actor == &pot.creator || actor == &pot.curator {
        Ok(())
    } else {
        Err(GTPotError::Unauthorized)
    }
}

fn contains_address(members: &Vec<Address>, address: &Address) -> bool {
    for i in 0..members.len() {
        if members.get_unchecked(i) == *address {
            return true;
        }
    }
    false
}

fn remove_address(members: &mut Vec<Address>, address: &Address) {
    for i in 0..members.len() {
        if members.get_unchecked(i) == *address {
            members.remove(i);
            return;
        }
    }
}

fn valid_pot_id(pot_id: &String) -> bool {
    if pot_id.len() != 12 {
        return false;
    }
    let mut chars = [0u8; 12];
    pot_id.copy_into_slice(&mut chars);
    if &chars[0..4] != b"POT-" {
        return false;
    }
    for b in &chars[4..12] {
        let valid = (b'0'..=b'9').contains(b)
            || (b'A'..=b'H').contains(b)
            || (b'J'..=b'K').contains(b)
            || (b'M'..=b'N').contains(b)
            || (b'P'..=b'T').contains(b)
            || (b'V'..=b'Z').contains(b);
        if !valid {
            return false;
        }
    }
    true
}

fn checked_i128_add(a: i128, b: i128) -> Result<i128, GTPotError> {
    a.checked_add(b).ok_or(GTPotError::ArithmeticError)
}

fn checked_i128_sub(a: i128, b: i128) -> Result<i128, GTPotError> {
    a.checked_sub(b).ok_or(GTPotError::ArithmeticError)
}

fn checked_i128_mul(a: i128, b: i128) -> Result<i128, GTPotError> {
    a.checked_mul(b).ok_or(GTPotError::ArithmeticError)
}

fn checked_u32_add(a: u32, b: u32) -> Result<u32, GTPotError> {
    a.checked_add(b).ok_or(GTPotError::ArithmeticError)
}

fn check_accounting(env: &Env, state: &State, pot: &Pot) -> Result<(), GTPotError> {
    if pot.held < 0
        || pot.payout_liability < 0
        || pot.refund_liability < 0
        || pot.outstanding_liability < 0
    {
        return Err(GTPotError::InsufficientFunds);
    }
    if state.aggregate_held < 0 || state.aggregate_owed < 0 {
        return Err(GTPotError::InsufficientActualBalance);
    }
    if pot.held < pot.outstanding_liability {
        return Err(GTPotError::InsufficientFunds);
    }
    if state.aggregate_held < state.aggregate_owed {
        return Err(GTPotError::InsufficientActualBalance);
    }
    let actual = token::Client::new(env, &state.sac).balance(&env.current_contract_address());
    if actual < state.aggregate_held {
        return Err(GTPotError::InsufficientActualBalance);
    }
    Ok(())
}

#[cfg(test)]
mod test;
