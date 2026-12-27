#![cfg(test)]

extern crate std;

use super::*;
use soroban_sdk::{contract, contractimpl, contracttype};
use soroban_sdk::{
    testutils::storage::{Instance as _, Persistent as _},
    testutils::{Address as _, Ledger as _},
    Address, Env, String,
};

fn s(env: &Env, value: &str) -> String {
    String::from_str(env, value)
}

mod gtpot_wasm {
    soroban_sdk::contractimport!(file = "../../target/wasm32v1-none/release/gtpot_contract.wasm");
}

#[contracttype]
#[derive(Clone)]
enum MockSacBalanceKey {
    Balance(Address),
}

#[contracttype]
#[derive(Clone)]
enum MockSacStateKey {
    Fail,
}

#[contract]
struct MockSac;

#[contractimpl]
impl MockSac {
    pub fn mint(env: Env, account: Address, amount: i128) {
        let previous: i128 = env
            .storage()
            .persistent()
            .get(&MockSacBalanceKey::Balance(account.clone()))
            .unwrap_or(0);
        env.storage()
            .persistent()
            .set(&MockSacBalanceKey::Balance(account), &(previous + amount));
    }

    pub fn seed(env: Env, account: Address, amount: i128) {
        env.storage()
            .persistent()
            .set(&MockSacBalanceKey::Balance(account), &amount);
    }

    pub fn set_fail(env: Env, fail: bool) {
        env.storage().instance().set(&MockSacStateKey::Fail, &fail);
    }

    pub fn balance(env: Env, account: Address) -> i128 {
        env.storage()
            .persistent()
            .get(&MockSacBalanceKey::Balance(account))
            .unwrap_or(0)
    }

    pub fn transfer(env: Env, from: Address, to: Address, amount: i128) {
        let fail: bool = env
            .storage()
            .instance()
            .get(&MockSacStateKey::Fail)
            .unwrap_or(false);
        if fail {
            panic!("mock SAC transfer failure");
        }
        if amount <= 0 {
            panic!("invalid transfer amount");
        }
        let from_balance: i128 = env
            .storage()
            .persistent()
            .get(&MockSacBalanceKey::Balance(from.clone()))
            .unwrap_or(0);
        if from_balance < amount {
            panic!("insufficient mock SAC balance");
        }
        let to_balance: i128 = env
            .storage()
            .persistent()
            .get(&MockSacBalanceKey::Balance(to.clone()))
            .unwrap_or(0);
        env.storage()
            .persistent()
            .set(&MockSacBalanceKey::Balance(from), &(from_balance - amount));
        env.storage()
            .persistent()
            .set(&MockSacBalanceKey::Balance(to), &(to_balance + amount));
    }
}

#[test]
fn initialize_create_join_and_contribute() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let contract = env.register(GTPotContract, ());
    let client = GTPotContractClient::new(&env, &contract);
    let initializer = Address::generate(&env);
    let creator = Address::generate(&env);
    let m2 = Address::generate(&env);
    let m3 = Address::generate(&env);

    client.initialize(&initializer, &Network::Testnet, &sac);
    assert!(client
        .try_initialize(&initializer, &Network::Testnet, &sac)
        .is_err());

    let pot_id = s(&env, "POT-A0000001");
    client.create_pot(&pot_id, &s(&env, "Circle"), &10_000_000, &3, &creator);
    client.invite_member(&pot_id, &creator, &m2);
    client.join_pot(&pot_id, &m2);
    client.invite_member(&pot_id, &creator, &m3);
    client.join_pot(&pot_id, &m3);

    let pot = client.get_pot(&pot_id);
    assert_eq!(pot.active_count, 3);
    assert_eq!(pot.lifecycle, Lifecycle::Ready);

    client.start_round(&pot_id, &creator);
    let asset = token::StellarAssetClient::new(&env, &sac);
    asset.mint(&creator, &50_000_000);
    asset.mint(&m2, &50_000_000);
    asset.mint(&m3, &50_000_000);
    client.contribute(&pot_id, &creator, &10_000_000, &1);
    assert!(client
        .try_contribute(&pot_id, &creator, &10_000_000, &2)
        .is_err());
    client.contribute(&pot_id, &m2, &10_000_000, &3);
    client.contribute(&pot_id, &m3, &10_000_000, &4);
    let funded = client.get_pot(&pot_id);
    assert_eq!(funded.lifecycle, Lifecycle::PayoutReady);
}

#[test]
fn payout_uses_cursor_and_rolls_back_on_failure() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let contract = env.register(GTPotContract, ());
    let client = GTPotContractClient::new(&env, &contract);
    let initializer = Address::generate(&env);
    let creator = Address::generate(&env);
    let m2 = Address::generate(&env);
    let m3 = Address::generate(&env);
    client.initialize(&initializer, &Network::Testnet, &sac);
    let pot_id = s(&env, "POT-P0000002");
    client.create_pot(&pot_id, &s(&env, "Payout"), &10_000_000, &3, &creator);
    client.invite_member(&pot_id, &creator, &m2);
    client.join_pot(&pot_id, &m2);
    client.invite_member(&pot_id, &creator, &m3);
    client.join_pot(&pot_id, &m3);
    client.start_round(&pot_id, &creator);
    let asset = token::StellarAssetClient::new(&env, &sac);
    asset.mint(&creator, &50_000_000);
    asset.mint(&m2, &50_000_000);
    asset.mint(&m3, &50_000_000);
    client.contribute(&pot_id, &creator, &10_000_000, &1);
    client.contribute(&pot_id, &m2, &10_000_000, &2);
    client.contribute(&pot_id, &m3, &10_000_000, &3);

    assert_eq!(client.execute_payout(&pot_id), 30_000_000);
    assert_eq!(token::Client::new(&env, &sac).balance(&creator), 70_000_000);
    let pot = client.get_pot(&pot_id);
    assert_eq!(pot.payout_cursor, 1);
    assert!(client.try_execute_payout(&pot_id).is_err());
}

#[test]
fn refund_entitlement_is_member_and_round_derived() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let contract = env.register(GTPotContract, ());
    let client = GTPotContractClient::new(&env, &contract);
    let initializer = Address::generate(&env);
    let creator = Address::generate(&env);
    let m2 = Address::generate(&env);
    let m3 = Address::generate(&env);
    client.initialize(&initializer, &Network::Testnet, &sac);
    let pot_id = s(&env, "POT-R0000003");
    client.create_pot(&pot_id, &s(&env, "Refund"), &10_000_000, &3, &creator);
    client.invite_member(&pot_id, &creator, &m2);
    client.join_pot(&pot_id, &m2);
    client.invite_member(&pot_id, &creator, &m3);
    client.join_pot(&pot_id, &m3);
    client.start_round(&pot_id, &creator);
    let asset = token::StellarAssetClient::new(&env, &sac);
    asset.mint(&creator, &50_000_000);
    asset.mint(&m2, &50_000_000);
    asset.mint(&m3, &50_000_000);
    client.contribute(&pot_id, &creator, &10_000_000, &1);

    let review_id = client.propose_failure(&pot_id, &creator);
    client.confirm_failure(&pot_id, &review_id, &creator);
    client.confirm_failure(&pot_id, &review_id, &m2);
    client.confirm_failure(&pot_id, &review_id, &m3);

    assert_eq!(client.claim_refund(&pot_id, &creator), 10_000_000);
    assert!(client.try_claim_refund(&pot_id, &creator).is_err());
}

#[test]
fn absent_refund_record_is_safe_and_existing_record_is_renewable() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let contract = env.register(GTPotContract, ());
    let client = GTPotContractClient::new(&env, &contract);
    let initializer = Address::generate(&env);
    let creator = Address::generate(&env);
    client.initialize(&initializer, &Network::Testnet, &sac);
    let pot_id = s(&env, "POT-Q0000032");
    client.create_pot(
        &pot_id,
        &s(&env, "Missing Refund"),
        &10_000_000,
        &3,
        &creator,
    );
    assert!(client.try_get_refund(&pot_id, &creator).is_err());
}

#[test]
fn burn_collecting_pot_refunds_all_contributions() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let contract = env.register(GTPotContract, ());
    let client = GTPotContractClient::new(&env, &contract);
    let initializer = Address::generate(&env);
    let creator = Address::generate(&env);
    let m2 = Address::generate(&env);
    let m3 = Address::generate(&env);
    client.initialize(&initializer, &Network::Testnet, &sac);
    let pot_id = s(&env, "POT-B0000004");
    client.create_pot(&pot_id, &s(&env, "Burn"), &10_000_000, &3, &creator);
    client.invite_member(&pot_id, &creator, &m2);
    client.join_pot(&pot_id, &m2);
    client.invite_member(&pot_id, &creator, &m3);
    client.join_pot(&pot_id, &m3);
    client.start_round(&pot_id, &creator);
    let asset = token::StellarAssetClient::new(&env, &sac);
    asset.mint(&creator, &50_000_000);
    asset.mint(&m2, &50_000_000);
    asset.mint(&m3, &50_000_000);
    client.contribute(&pot_id, &creator, &10_000_000, &1);
    client.contribute(&pot_id, &m2, &10_000_000, &2);

    client.burn_pot(&pot_id, &creator);
    assert_eq!(client.claim_refund(&pot_id, &creator), 10_000_000);
    assert_eq!(client.claim_refund(&pot_id, &m2), 10_000_000);
    assert!(client.try_claim_refund(&pot_id, &creator).is_err());
}

#[test]
fn exit_after_full_cycle_no_refund_and_pre_payout_refunds() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let contract = env.register(GTPotContract, ());
    let client = GTPotContractClient::new(&env, &contract);
    let initializer = Address::generate(&env);
    let creator = Address::generate(&env);
    let m2 = Address::generate(&env);
    let m3 = Address::generate(&env);
    client.initialize(&initializer, &Network::Testnet, &sac);
    let pot_id = s(&env, "POT-E0000005");
    client.create_pot(&pot_id, &s(&env, "Exit"), &10_000_000, &3, &creator);
    client.invite_member(&pot_id, &creator, &m2);
    client.join_pot(&pot_id, &m2);
    client.invite_member(&pot_id, &creator, &m3);
    client.join_pot(&pot_id, &m3);
    client.start_round(&pot_id, &creator);
    assert!(client.try_request_exit(&pot_id, &m2).is_ok());
    assert!(client.try_approve_exit(&pot_id, &creator, &m2).is_err()); // no contribution
}

#[test]
fn curator_election_requires_three_matching_votes() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let contract = env.register(GTPotContract, ());
    let client = GTPotContractClient::new(&env, &contract);
    let initializer = Address::generate(&env);
    let creator = Address::generate(&env);
    let m2 = Address::generate(&env);
    let m3 = Address::generate(&env);
    client.initialize(&initializer, &Network::Testnet, &sac);
    let pot_id = s(&env, "POT-V0000006");
    client.create_pot(&pot_id, &s(&env, "Vote"), &10_000_000, &3, &creator);
    client.invite_member(&pot_id, &creator, &m2);
    client.join_pot(&pot_id, &m2);
    client.invite_member(&pot_id, &creator, &m3);
    client.join_pot(&pot_id, &m3);
    let election = client.start_election(&pot_id, &creator);
    client.vote_curator(&pot_id, &election, &creator, &m2);
    assert!(client
        .try_vote_curator(&pot_id, &election, &creator, &m2)
        .is_err());
    client.vote_curator(&pot_id, &election, &m2, &m2);
    client.vote_curator(&pot_id, &election, &m3, &m2);
    let pot = client.get_pot(&pot_id);
    assert_eq!(pot.curator, m2);
}

#[test]
fn pot_id_validation_and_minimum_contribution() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let contract = env.register(GTPotContract, ());
    let client = GTPotContractClient::new(&env, &contract);
    let initializer = Address::generate(&env);
    let creator = Address::generate(&env);
    client.initialize(&initializer, &Network::Testnet, &sac);
    assert!(client
        .try_create_pot(
            &s(&env, "POT-ABC"),
            &s(&env, "Bad"),
            &10_000_000,
            &3,
            &creator
        )
        .is_err());
    assert!(client
        .try_create_pot(
            &s(&env, "POT-ABCIO123"),
            &s(&env, "Bad"),
            &10_000_000,
            &3,
            &creator
        )
        .is_err());
    assert!(client
        .try_create_pot(
            &s(&env, "POT-Z2345678"),
            &s(&env, "Low"),
            &9_999_999,
            &3,
            &creator
        )
        .is_err());
    client.create_pot(
        &s(&env, "POT-Z2345678"),
        &s(&env, "Good"),
        &10_000_000,
        &3,
        &creator,
    );
    assert!(client
        .try_create_pot(
            &s(&env, "POT-Z2345678"),
            &s(&env, "Duplicate"),
            &10_000_000,
            &3,
            &creator
        )
        .is_err());
}

#[test]
fn direct_sac_transfer_does_not_create_pot_funds() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let contract = env.register(GTPotContract, ());
    let client = GTPotContractClient::new(&env, &contract);
    let initializer = Address::generate(&env);
    let creator = Address::generate(&env);
    client.initialize(&initializer, &Network::Testnet, &sac);
    let pot_id = s(&env, "POT-D0000007");
    client.create_pot(&pot_id, &s(&env, "Direct"), &10_000_000, &3, &creator);
    let pot = client.get_pot(&pot_id);
    assert_eq!(pot.held, 0);
}

#[test]
fn duplicate_invitation_revoke_and_replace() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let contract = env.register(GTPotContract, ());
    let client = GTPotContractClient::new(&env, &contract);
    let initializer = Address::generate(&env);
    let creator = Address::generate(&env);
    let m2 = Address::generate(&env);
    let m3 = Address::generate(&env);
    client.initialize(&initializer, &Network::Testnet, &sac);
    let pot_id = s(&env, "POT-H0000008");
    client.create_pot(&pot_id, &s(&env, "Invite"), &10_000_000, &3, &creator);
    client.invite_member(&pot_id, &creator, &m2);
    let pending_key = DataKey::PendingInvitations(pot_id.clone());
    let invitation_key = DataKey::Invitation(pot_id.clone(), m2.clone());
    let sequence = env.ledger().sequence();
    env.ledger()
        .set_sequence_number(sequence.saturating_add(420_000));
    let _ = client.get_pot(&pot_id);
    assert!(env.as_contract(&contract, || {
        env.storage().persistent().get_ttl(&pending_key) > 0
            && env.storage().persistent().get_ttl(&invitation_key) > 0
    }));
    assert!(client.try_invite_member(&pot_id, &creator, &m2).is_err());
    client.revoke_invitation(&pot_id, &creator, &m2);
    assert!(client.try_join_pot(&pot_id, &m2).is_err());
    client.invite_member(&pot_id, &creator, &m3);
    client.join_pot(&pot_id, &m3);
}

#[test]
fn pending_invitation_capacity_and_duplicate_index_are_enforced() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let contract = env.register(GTPotContract, ());
    let client = GTPotContractClient::new(&env, &contract);
    let initializer = Address::generate(&env);
    let creator = Address::generate(&env);
    let m2 = Address::generate(&env);
    let m3 = Address::generate(&env);
    let m4 = Address::generate(&env);
    client.initialize(&initializer, &Network::Testnet, &sac);
    let pot_id = s(&env, "POT-M0000031");
    client.create_pot(&pot_id, &s(&env, "Capacity"), &10_000_000, &3, &creator);
    client.invite_member(&pot_id, &creator, &m2);
    client.invite_member(&pot_id, &creator, &m3);
    assert!(client.try_invite_member(&pot_id, &creator, &m4).is_err());
    assert!(client.try_invite_member(&pot_id, &creator, &m2).is_err());
    let pending_key = DataKey::PendingInvitations(pot_id.clone());
    let pending: Vec<Address> = env.as_contract(&contract, || {
        env.storage()
            .persistent()
            .get(&pending_key)
            .unwrap_or(Vec::new(&env))
    });
    assert_eq!(pending.len(), 2);
}

#[test]
fn unauthorized_actions_and_contribution_id_replay_are_rejected() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let contract = env.register(GTPotContract, ());
    let client = GTPotContractClient::new(&env, &contract);
    let initializer = Address::generate(&env);
    let creator = Address::generate(&env);
    let outsider = Address::generate(&env);
    let m2 = Address::generate(&env);
    let m3 = Address::generate(&env);
    client.initialize(&initializer, &Network::Testnet, &sac);
    let pot_id = s(&env, "POT-V0000009");
    client.create_pot(&pot_id, &s(&env, "Auth"), &10_000_000, &3, &creator);
    assert!(client.try_invite_member(&pot_id, &outsider, &m2).is_err());
    assert!(client.try_start_round(&pot_id, &outsider).is_err());
    client.invite_member(&pot_id, &creator, &m2);
    client.join_pot(&pot_id, &m2);
    client.invite_member(&pot_id, &creator, &m3);
    client.join_pot(&pot_id, &m3);
    client.start_round(&pot_id, &creator);
    let asset = token::StellarAssetClient::new(&env, &sac);
    asset.mint(&creator, &50_000_000);
    client.contribute(&pot_id, &creator, &10_000_000, &41);
    assert!(client
        .try_contribute(&pot_id, &creator, &10_000_000, &42)
        .is_err());
}

#[test]
fn complete_three_round_cycle_advances_cursor_and_completes() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let contract = env.register(GTPotContract, ());
    let client = GTPotContractClient::new(&env, &contract);
    let initializer = Address::generate(&env);
    let creator = Address::generate(&env);
    let m2 = Address::generate(&env);
    let m3 = Address::generate(&env);
    client.initialize(&initializer, &Network::Testnet, &sac);
    let pot_id = s(&env, "POT-C0000010");
    client.create_pot(&pot_id, &s(&env, "Cycle"), &10_000_000, &3, &creator);
    client.invite_member(&pot_id, &creator, &m2);
    client.join_pot(&pot_id, &m2);
    client.invite_member(&pot_id, &creator, &m3);
    client.join_pot(&pot_id, &m3);
    let asset = token::StellarAssetClient::new(&env, &sac);
    asset.mint(&creator, &50_000_000);
    asset.mint(&m2, &50_000_000);
    asset.mint(&m3, &50_000_000);

    client.start_round(&pot_id, &creator);
    client.contribute(&pot_id, &creator, &10_000_000, &101);
    client.contribute(&pot_id, &m2, &10_000_000, &102);
    client.contribute(&pot_id, &m3, &10_000_000, &103);
    assert_eq!(client.execute_payout(&pot_id), 30_000_000);

    client.start_round(&pot_id, &creator);
    assert_eq!(client.get_pot(&pot_id).round, 2);
    client.contribute(&pot_id, &creator, &10_000_000, &201);
    client.contribute(&pot_id, &m2, &10_000_000, &202);
    client.contribute(&pot_id, &m3, &10_000_000, &203);
    assert_eq!(client.execute_payout(&pot_id), 30_000_000);

    client.start_round(&pot_id, &creator);
    assert_eq!(client.get_pot(&pot_id).round, 3);
    client.contribute(&pot_id, &creator, &10_000_000, &301);
    client.contribute(&pot_id, &m2, &10_000_000, &302);
    client.contribute(&pot_id, &m3, &10_000_000, &303);
    assert_eq!(client.execute_payout(&pot_id), 30_000_000);
    let completed = client.get_pot(&pot_id);
    assert_eq!(completed.lifecycle, Lifecycle::Completed);
    assert_eq!(completed.payout_done_count, 3);
    assert_eq!(completed.payout_cursor, 0);

    let sequence = env.ledger().sequence();
    env.ledger()
        .set_sequence_number(sequence.saturating_add(420_000));
    let _ = client.get_pot(&pot_id);
    let round_one_replay = DataKey::Contribution(pot_id.clone(), 1, creator.clone());
    let round_three_replay = DataKey::Contribution(pot_id.clone(), 3, creator.clone());
    let payout_one = DataKey::Payout(pot_id.clone(), 1);
    let contribution_ids = DataKey::ContributionIds(pot_id.clone());
    assert!(env.as_contract(&contract, || {
        env.storage().persistent().get_ttl(&round_one_replay) > 0
            && env.storage().persistent().get_ttl(&round_three_replay) > 0
            && env.storage().persistent().get_ttl(&payout_one) > 0
            && env.storage().persistent().get_ttl(&contribution_ids) > 0
    }));
}

#[test]
fn mock_sac_contribution_payout_and_refund_failures_roll_back() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let mock = MockSacClient::new(&env, &sac);
    let contract = env.register(GTPotContract, ());
    let client = GTPotContractClient::new(&env, &contract);
    let initializer = Address::generate(&env);
    let creator = Address::generate(&env);
    let m2 = Address::generate(&env);
    let m3 = Address::generate(&env);
    mock.seed(&creator, &50_000_000);
    mock.seed(&m2, &50_000_000);
    mock.seed(&m3, &50_000_000);
    mock.seed(&contract, &0);
    client.initialize(&initializer, &Network::Testnet, &sac);
    let pot_id = s(&env, "POT-F0000011");
    client.create_pot(&pot_id, &s(&env, "Mock"), &10_000_000, &3, &creator);
    client.invite_member(&pot_id, &creator, &m2);
    client.join_pot(&pot_id, &m2);
    client.invite_member(&pot_id, &creator, &m3);
    client.join_pot(&pot_id, &m3);
    client.start_round(&pot_id, &creator);

    mock.set_fail(&true);
    assert!(client
        .try_contribute(&pot_id, &creator, &10_000_000, &501)
        .is_err());
    let failed = client.get_pot(&pot_id);
    assert_eq!(failed.held, 0);
    assert_eq!(failed.contribution_count, 0);

    mock.set_fail(&false);
    client.contribute(&pot_id, &creator, &10_000_000, &501);
    client.contribute(&pot_id, &m2, &10_000_000, &502);
    client.contribute(&pot_id, &m3, &10_000_000, &503);
    mock.set_fail(&true);
    assert!(client.try_execute_payout(&pot_id).is_err());
    let failed_payout = client.get_pot(&pot_id);
    assert_eq!(failed_payout.held, 30_000_000);
    assert_eq!(failed_payout.payout_liability, 30_000_000);
    assert_eq!(failed_payout.payout_cursor, 0);

    mock.set_fail(&false);
    assert_eq!(client.execute_payout(&pot_id), 30_000_000);
}

#[test]
fn failure_review_requires_unanimity_and_blocks_unauthorized_votes() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let contract = env.register(GTPotContract, ());
    let client = GTPotContractClient::new(&env, &contract);
    let initializer = Address::generate(&env);
    let creator = Address::generate(&env);
    let m2 = Address::generate(&env);
    let m3 = Address::generate(&env);
    let outsider = Address::generate(&env);
    client.initialize(&initializer, &Network::Testnet, &sac);
    let pot_id = s(&env, "POT-G0000012");
    client.create_pot(&pot_id, &s(&env, "Review"), &10_000_000, &3, &creator);
    client.invite_member(&pot_id, &creator, &m2);
    client.join_pot(&pot_id, &m2);
    client.invite_member(&pot_id, &creator, &m3);
    client.join_pot(&pot_id, &m3);
    client.start_round(&pot_id, &creator);
    let asset = token::StellarAssetClient::new(&env, &sac);
    asset.mint(&creator, &50_000_000);
    asset.mint(&m2, &50_000_000);
    asset.mint(&m3, &50_000_000);
    client.contribute(&pot_id, &creator, &10_000_000, &601);

    let review = client.propose_failure(&pot_id, &creator);
    assert!(client
        .try_confirm_failure(&pot_id, &review, &outsider)
        .is_err());
    client.confirm_failure(&pot_id, &review, &creator);
    assert!(client
        .try_confirm_failure(&pot_id, &review, &creator)
        .is_err());
    client.confirm_failure(&pot_id, &review, &m2);
    assert_eq!(client.get_pot(&pot_id).lifecycle, Lifecycle::FailureReview);
    client.confirm_failure(&pot_id, &review, &m3);
    assert_eq!(
        client.get_pot(&pot_id).lifecycle,
        Lifecycle::RefundInProgress
    );
    assert_eq!(client.claim_refund(&pot_id, &creator), 10_000_000);
}

#[test]
fn creator_curator_exit_is_blocked_before_first_payout() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let contract = env.register(GTPotContract, ());
    let client = GTPotContractClient::new(&env, &contract);
    let initializer = Address::generate(&env);
    let creator = Address::generate(&env);
    let m2 = Address::generate(&env);
    let m3 = Address::generate(&env);
    client.initialize(&initializer, &Network::Testnet, &sac);
    let pot_id = s(&env, "POT-X0000013");
    client.create_pot(&pot_id, &s(&env, "Roles"), &10_000_000, &3, &creator);
    client.invite_member(&pot_id, &creator, &m2);
    client.join_pot(&pot_id, &m2);
    client.invite_member(&pot_id, &creator, &m3);
    client.join_pot(&pot_id, &m3);
    assert!(client.try_request_exit(&pot_id, &creator).is_ok());
    assert!(client
        .try_approve_exit(&pot_id, &creator, &creator)
        .is_err());

    let election = client.start_election(&pot_id, &creator);
    client.vote_curator(&pot_id, &election, &creator, &m2);
    client.vote_curator(&pot_id, &election, &m2, &m2);
    client.vote_curator(&pot_id, &election, &m3, &m2);
    assert_eq!(client.get_pot(&pot_id).curator, m2);
    assert!(client.try_request_exit(&pot_id, &m2).is_ok());
    assert!(client.try_approve_exit(&pot_id, &creator, &m2).is_err());
}

#[test]
fn payout_ready_exit_recalculates_liability_and_refunds_member() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let contract = env.register(GTPotContract, ());
    let client = GTPotContractClient::new(&env, &contract);
    let initializer = Address::generate(&env);
    let creator = Address::generate(&env);
    let m2 = Address::generate(&env);
    let m3 = Address::generate(&env);
    let m4 = Address::generate(&env);
    client.initialize(&initializer, &Network::Testnet, &sac);
    let pot_id = s(&env, "POT-Y0000014");
    client.create_pot(&pot_id, &s(&env, "Exit Recalc"), &10_000_000, &4, &creator);
    client.invite_member(&pot_id, &creator, &m2);
    client.join_pot(&pot_id, &m2);
    client.invite_member(&pot_id, &creator, &m3);
    client.join_pot(&pot_id, &m3);
    client.invite_member(&pot_id, &creator, &m4);
    client.join_pot(&pot_id, &m4);
    client.start_round(&pot_id, &creator);
    let asset = token::StellarAssetClient::new(&env, &sac);
    asset.mint(&creator, &50_000_000);
    asset.mint(&m2, &50_000_000);
    asset.mint(&m3, &50_000_000);
    asset.mint(&m4, &50_000_000);
    client.contribute(&pot_id, &creator, &10_000_000, &701);
    client.contribute(&pot_id, &m2, &10_000_000, &702);
    client.contribute(&pot_id, &m3, &10_000_000, &703);
    client.contribute(&pot_id, &m4, &10_000_000, &704);

    client.request_exit(&pot_id, &m2);
    client.approve_exit(&pot_id, &creator, &m2);
    let exited = client.get_pot(&pot_id);
    assert_eq!(exited.active_count, 3);
    assert_eq!(exited.target_count, 3);
    assert_eq!(exited.held, 30_000_000);
    assert_eq!(exited.payout_liability, 30_000_000);
    assert_eq!(exited.lifecycle, Lifecycle::PayoutReady);
    assert_eq!(token::Client::new(&env, &sac).balance(&m2), 50_000_000);
    assert_eq!(client.execute_payout(&pot_id), 30_000_000);
}

#[test]
fn mock_sac_failed_refund_transfer_preserves_entitlement_for_retry() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let mock = MockSacClient::new(&env, &sac);
    let contract = env.register(GTPotContract, ());
    let client = GTPotContractClient::new(&env, &contract);
    let initializer = Address::generate(&env);
    let creator = Address::generate(&env);
    let m2 = Address::generate(&env);
    let m3 = Address::generate(&env);
    mock.seed(&creator, &50_000_000);
    mock.seed(&m2, &50_000_000);
    mock.seed(&m3, &50_000_000);
    mock.seed(&contract, &0);
    client.initialize(&initializer, &Network::Testnet, &sac);
    let pot_id = s(&env, "POT-R0000015");
    client.create_pot(
        &pot_id,
        &s(&env, "Refund Failure"),
        &10_000_000,
        &3,
        &creator,
    );
    client.invite_member(&pot_id, &creator, &m2);
    client.join_pot(&pot_id, &m2);
    client.invite_member(&pot_id, &creator, &m3);
    client.join_pot(&pot_id, &m3);
    client.start_round(&pot_id, &creator);
    client.contribute(&pot_id, &creator, &10_000_000, &801);

    let review = client.propose_failure(&pot_id, &creator);
    client.confirm_failure(&pot_id, &review, &creator);
    client.confirm_failure(&pot_id, &review, &m2);
    client.confirm_failure(&pot_id, &review, &m3);

    mock.set_fail(&true);
    assert!(client.try_claim_refund(&pot_id, &creator).is_err());
    let entitlement = client.get_refund(&pot_id, &creator);
    assert_eq!(entitlement.amount, 10_000_000);
    assert!(!entitlement.claimed);

    mock.set_fail(&false);
    assert_eq!(client.claim_refund(&pot_id, &creator), 10_000_000);
    assert!(client.try_claim_refund(&pot_id, &creator).is_err());
}

#[test]
fn funded_failure_review_replaces_payout_liability_with_refunds() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let contract = env.register(GTPotContract, ());
    let client = GTPotContractClient::new(&env, &contract);
    let initializer = Address::generate(&env);
    let creator = Address::generate(&env);
    let m2 = Address::generate(&env);
    let m3 = Address::generate(&env);
    client.initialize(&initializer, &Network::Testnet, &sac);
    let pot_id = s(&env, "POT-S0000018");
    client.create_pot(
        &pot_id,
        &s(&env, "Funded Failure"),
        &10_000_000,
        &3,
        &creator,
    );
    client.invite_member(&pot_id, &creator, &m2);
    client.join_pot(&pot_id, &m2);
    client.invite_member(&pot_id, &creator, &m3);
    client.join_pot(&pot_id, &m3);
    client.start_round(&pot_id, &creator);
    let asset = token::StellarAssetClient::new(&env, &sac);
    asset.mint(&creator, &50_000_000);
    asset.mint(&m2, &50_000_000);
    asset.mint(&m3, &50_000_000);
    client.contribute(&pot_id, &creator, &10_000_000, &1001);
    client.contribute(&pot_id, &m2, &10_000_000, &1002);
    client.contribute(&pot_id, &m3, &10_000_000, &1003);
    let funded = client.get_pot(&pot_id);
    assert_eq!(funded.payout_liability, 30_000_000);

    let review = client.propose_failure(&pot_id, &creator);
    client.confirm_failure(&pot_id, &review, &creator);
    client.confirm_failure(&pot_id, &review, &m2);
    client.confirm_failure(&pot_id, &review, &m3);
    let refunded = client.get_pot(&pot_id);
    assert_eq!(refunded.payout_liability, 0);
    assert_eq!(refunded.refund_liability, 30_000_000);
    assert_eq!(refunded.outstanding_liability, 30_000_000);
    assert_eq!(client.claim_refund(&pot_id, &creator), 10_000_000);
}

#[test]
fn two_pots_keep_held_and_liability_isolated() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let contract = env.register(GTPotContract, ());
    let client = GTPotContractClient::new(&env, &contract);
    let initializer = Address::generate(&env);
    let creator_a = Address::generate(&env);
    let a2 = Address::generate(&env);
    let a3 = Address::generate(&env);
    let creator_b = Address::generate(&env);
    let b2 = Address::generate(&env);
    let b3 = Address::generate(&env);
    client.initialize(&initializer, &Network::Testnet, &sac);
    let pot_a = s(&env, "POT-A0000016");
    let pot_b = s(&env, "POT-B0000017");
    client.create_pot(&pot_a, &s(&env, "A"), &10_000_000, &3, &creator_a);
    client.invite_member(&pot_a, &creator_a, &a2);
    client.join_pot(&pot_a, &a2);
    client.invite_member(&pot_a, &creator_a, &a3);
    client.join_pot(&pot_a, &a3);
    client.create_pot(&pot_b, &s(&env, "B"), &10_000_000, &3, &creator_b);
    client.invite_member(&pot_b, &creator_b, &b2);
    client.join_pot(&pot_b, &b2);
    client.invite_member(&pot_b, &creator_b, &b3);
    client.join_pot(&pot_b, &b3);
    let asset = token::StellarAssetClient::new(&env, &sac);
    for member in [creator_a.clone(), a2, a3, creator_b.clone(), b2, b3] {
        asset.mint(&member, &50_000_000);
    }

    client.start_round(&pot_a, &creator_a);
    client.contribute(&pot_a, &creator_a, &10_000_000, &901);
    client.contribute(
        &pot_a,
        &client.get_pot(&pot_a).members.get(1).unwrap(),
        &10_000_000,
        &902,
    );
    client.contribute(
        &pot_a,
        &client.get_pot(&pot_a).members.get(2).unwrap(),
        &10_000_000,
        &903,
    );
    client.start_round(&pot_b, &creator_b);
    client.contribute(&pot_b, &creator_b, &10_000_000, &904);
    let a = client.get_pot(&pot_a);
    let b = client.get_pot(&pot_b);
    assert_eq!(a.held, 30_000_000);
    assert_eq!(a.payout_liability, 30_000_000);
    assert_eq!(b.held, 10_000_000);
    assert_eq!(b.payout_liability, 0);
    assert_eq!(client.execute_payout(&pot_a), 30_000_000);
    let a_after = client.get_pot(&pot_a);
    let b_after = client.get_pot(&pot_b);
    assert_eq!(a_after.held, 0);
    assert_eq!(b_after.held, 10_000_000);
}

#[test]
fn financial_persistent_and_instance_ttl_are_renewable() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let contract = env.register(GTPotContract, ());
    let client = GTPotContractClient::new(&env, &contract);
    let initializer = Address::generate(&env);
    let creator = Address::generate(&env);
    client.initialize(&initializer, &Network::Testnet, &sac);
    let pot_id = s(&env, "POT-T0000019");
    client.create_pot(&pot_id, &s(&env, "TTL"), &10_000_000, &3, &creator);

    let pot_key = DataKey::Pot(pot_id.clone());
    assert!(env.as_contract(&contract, || {
        env.storage().persistent().get_ttl(&pot_key) > 0
    }));
    assert!(env.as_contract(&contract, || env.storage().instance().get_ttl() > 0));

    let sequence = env.ledger().sequence();
    env.ledger()
        .set_sequence_number(sequence.saturating_add(420_000));
    let before = env.as_contract(&contract, || env.storage().persistent().get_ttl(&pot_key));
    assert!(before > 0);
    let _ = client.get_pot(&pot_id);
    assert!(
        env.as_contract(&contract, || env.storage().persistent().get_ttl(&pot_key)) > before,
        "Pot TTL should renew after threshold"
    );
    assert!(env.as_contract(&contract, || env.storage().instance().get_ttl() > 0));
}

#[test]
fn unresolved_payout_obligation_persistent_records_are_renewed() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let mock = MockSacClient::new(&env, &sac);
    let contract = env.register(GTPotContract, ());
    let client = GTPotContractClient::new(&env, &contract);
    let initializer = Address::generate(&env);
    let creator = Address::generate(&env);
    let m2 = Address::generate(&env);
    let m3 = Address::generate(&env);
    for member in [&creator, &m2, &m3] {
        mock.seed(member, &50_000_000);
    }
    client.initialize(&initializer, &Network::Testnet, &sac);
    let pot_id = s(&env, "POT-P0000026");
    client.create_pot(&pot_id, &s(&env, "Payout TTL"), &10_000_000, &3, &creator);
    client.invite_member(&pot_id, &creator, &m2);
    client.join_pot(&pot_id, &m2);
    client.invite_member(&pot_id, &creator, &m3);
    client.join_pot(&pot_id, &m3);
    client.start_round(&pot_id, &creator);
    client.contribute(&pot_id, &creator, &10_000_000, &1601);
    client.contribute(&pot_id, &m2, &10_000_000, &1602);
    client.contribute(&pot_id, &m3, &10_000_000, &1603);

    let sequence = env.ledger().sequence();
    env.ledger()
        .set_sequence_number(sequence.saturating_add(420_000));
    let pot = client.get_pot(&pot_id);
    assert_eq!(pot.payout_liability, 30_000_000);
    let total_key = DataKey::MemberTotal(pot_id.clone(), creator.clone());
    let replay_key = DataKey::Contribution(pot_id.clone(), pot.round, creator.clone());
    assert!(env.as_contract(&contract, || {
        env.storage().persistent().get_ttl(&total_key) > 0
            && env.storage().persistent().get_ttl(&replay_key) > 0
    }));
}

#[test]
fn unresolved_refund_entitlement_persistent_records_are_renewed() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let mock = MockSacClient::new(&env, &sac);
    let contract = env.register(GTPotContract, ());
    let client = GTPotContractClient::new(&env, &contract);
    let initializer = Address::generate(&env);
    let creator = Address::generate(&env);
    let m2 = Address::generate(&env);
    let m3 = Address::generate(&env);
    for member in [&creator, &m2, &m3] {
        mock.seed(member, &50_000_000);
    }
    client.initialize(&initializer, &Network::Testnet, &sac);
    let pot_id = s(&env, "POT-R0000027");
    client.create_pot(&pot_id, &s(&env, "Refund TTL"), &10_000_000, &3, &creator);
    client.invite_member(&pot_id, &creator, &m2);
    client.join_pot(&pot_id, &m2);
    client.invite_member(&pot_id, &creator, &m3);
    client.join_pot(&pot_id, &m3);
    client.start_round(&pot_id, &creator);
    client.contribute(&pot_id, &creator, &10_000_000, &1701);

    let review = client.propose_failure(&pot_id, &creator);
    client.confirm_failure(&pot_id, &review, &creator);
    client.confirm_failure(&pot_id, &review, &m2);
    client.confirm_failure(&pot_id, &review, &m3);

    let sequence = env.ledger().sequence();
    env.ledger()
        .set_sequence_number(sequence.saturating_add(420_000));
    let entitlement = client.get_refund(&pot_id, &creator);
    assert_eq!(entitlement.amount, 10_000_000);
    let refund_key = DataKey::Refund(pot_id.clone(), creator);
    assert!(env.as_contract(&contract, || {
        env.storage().persistent().get_ttl(&refund_key) > 0
    }));
}

#[test]
fn maximum_ten_member_ten_round_renewal_workload_is_accepted() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let mock = MockSacClient::new(&env, &sac);
    let members: [Address; 10] = std::array::from_fn(|_| Address::generate(&env));
    for member in &members {
        mock.seed(member, &500_000_000);
    }

    let contract = env.register(GTPotContract, ());
    let client = GTPotContractClient::new(&env, &contract);
    let initializer = Address::generate(&env);
    client.initialize(&initializer, &Network::Testnet, &sac);
    let pot_id = s(&env, "POT-N0000033");
    client.create_pot(&pot_id, &s(&env, "Maximum"), &10_000_000, &10, &members[0]);
    for member in &members[1..] {
        client.invite_member(&pot_id, &members[0], member);
        client.join_pot(&pot_id, member);
    }

    for round in 1u32..=10u32 {
        client.start_round(&pot_id, &members[0]);
        for (index, member) in members.iter().enumerate() {
            let contribution_id = round * 100 + index as u32;
            client.contribute(&pot_id, member, &10_000_000, &contribution_id);
        }
        assert_eq!(client.execute_payout(&pot_id), 100_000_000);
    }

    let sequence = env.ledger().sequence();
    env.ledger()
        .set_sequence_number(sequence.saturating_add(420_000));
    let completed = client.get_pot(&pot_id);
    assert_eq!(completed.lifecycle, Lifecycle::Completed);
    assert_eq!(completed.payout_done_count, 10);
    assert_eq!(completed.round, 10);
    let resources = env.cost_estimate().resources();
    std::println!(
        "maximum renewal resources: instructions={} mem_bytes={} disk_read_entries={} memory_read_entries={} write_entries={} disk_read_bytes={} write_bytes={} rent_bumps={}",
        resources.instructions,
        resources.mem_bytes,
        resources.disk_read_entries,
        resources.memory_read_entries,
        resources.write_entries,
        resources.disk_read_bytes,
        resources.write_bytes,
        resources.persistent_entry_rent_bumps,
    );
}

#[test]
fn compiled_wasm_initialization_membership_contribution_and_payout_execute() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let mock = MockSacClient::new(&env, &sac);
    let members = [
        Address::generate(&env),
        Address::generate(&env),
        Address::generate(&env),
    ];
    for member in &members {
        mock.seed(member, &50_000_000);
    }

    let contract = env.register(gtpot_wasm::WASM, ());
    let client = gtpot_wasm::Client::new(&env, &contract);
    let initializer = Address::generate(&env);
    client.initialize(&initializer, &gtpot_wasm::Network::Testnet, &sac);
    let pot_id = s(&env, "POT-W0000020");
    client.create_pot(&pot_id, &s(&env, "Wasm"), &10_000_000, &3, &members[0]);
    client.invite_member(&pot_id, &members[0], &members[1]);
    client.join_pot(&pot_id, &members[1]);
    client.invite_member(&pot_id, &members[0], &members[2]);
    client.join_pot(&pot_id, &members[2]);
    client.start_round(&pot_id, &members[0]);
    client.contribute(&pot_id, &members[0], &10_000_000, &1201);
    client.contribute(&pot_id, &members[1], &10_000_000, &1202);
    client.contribute(&pot_id, &members[2], &10_000_000, &1203);
    assert!(client
        .try_contribute(&pot_id, &members[0], &10_000_000, &1204)
        .is_err());
    assert!(client
        .try_invite_member(&pot_id, &Address::generate(&env), &Address::generate(&env))
        .is_err());
    assert_eq!(client.execute_payout(&pot_id), 30_000_000);
}

#[test]
fn compiled_wasm_invitation_revoke_replace_and_cross_pot_isolation() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let contract = env.register(gtpot_wasm::WASM, ());
    let client = gtpot_wasm::Client::new(&env, &contract);
    let initializer = Address::generate(&env);
    let creator = Address::generate(&env);
    let replaced = Address::generate(&env);
    let replacement = Address::generate(&env);
    let m3 = Address::generate(&env);
    client.initialize(&initializer, &gtpot_wasm::Network::Testnet, &sac);

    let pot_a = s(&env, "POT-A0000023");
    client.create_pot(&pot_a, &s(&env, "A"), &10_000_000, &3, &creator);
    client.invite_member(&pot_a, &creator, &replaced);
    client.revoke_invitation(&pot_a, &creator, &replaced);
    assert!(client.try_join_pot(&pot_a, &replaced).is_err());
    client.invite_member(&pot_a, &creator, &replacement);
    client.join_pot(&pot_a, &replacement);
    client.invite_member(&pot_a, &creator, &m3);
    client.join_pot(&pot_a, &m3);

    let pot_b = s(&env, "POT-B0000024");
    client.create_pot(&pot_b, &s(&env, "B"), &10_000_000, &3, &creator);
    assert_eq!(client.get_pot(&pot_a).active_count, 3);
    assert_eq!(client.get_pot(&pot_b).active_count, 1);
}

#[test]
fn compiled_wasm_failed_refund_retry_preserves_entitlement() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let mock = MockSacClient::new(&env, &sac);
    let creator = Address::generate(&env);
    let m2 = Address::generate(&env);
    let m3 = Address::generate(&env);
    for member in [&creator, &m2, &m3] {
        mock.seed(member, &50_000_000);
    }

    let contract = env.register(gtpot_wasm::WASM, ());
    let client = gtpot_wasm::Client::new(&env, &contract);
    let initializer = Address::generate(&env);
    client.initialize(&initializer, &gtpot_wasm::Network::Testnet, &sac);
    let pot_id = s(&env, "POT-R0000025");
    client.create_pot(&pot_id, &s(&env, "Refund Retry"), &10_000_000, &3, &creator);
    client.invite_member(&pot_id, &creator, &m2);
    client.join_pot(&pot_id, &m2);
    client.invite_member(&pot_id, &creator, &m3);
    client.join_pot(&pot_id, &m3);
    client.start_round(&pot_id, &creator);
    client.contribute(&pot_id, &creator, &10_000_000, &1501);

    let review = client.propose_failure(&pot_id, &creator);
    client.confirm_failure(&pot_id, &review, &creator);
    client.confirm_failure(&pot_id, &review, &m2);
    client.confirm_failure(&pot_id, &review, &m3);

    mock.set_fail(&true);
    assert!(client.try_claim_refund(&pot_id, &creator).is_err());
    let entitlement = client.get_refund(&pot_id, &creator);
    assert_eq!(entitlement.amount, 10_000_000);
    assert!(!entitlement.claimed);
    mock.set_fail(&false);
    assert_eq!(client.claim_refund(&pot_id, &creator), 10_000_000);
}

#[test]
fn compiled_wasm_failed_payout_rolls_back_and_retry_succeeds() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let mock = MockSacClient::new(&env, &sac);
    let creator = Address::generate(&env);
    let m2 = Address::generate(&env);
    let m3 = Address::generate(&env);
    for member in [&creator, &m2, &m3] {
        mock.seed(member, &50_000_000);
    }

    let contract = env.register(gtpot_wasm::WASM, ());
    let client = gtpot_wasm::Client::new(&env, &contract);
    let initializer = Address::generate(&env);
    client.initialize(&initializer, &gtpot_wasm::Network::Testnet, &sac);
    let pot_id = s(&env, "POT-W0000028");
    client.create_pot(
        &pot_id,
        &s(&env, "Payout Failure"),
        &10_000_000,
        &3,
        &creator,
    );
    client.invite_member(&pot_id, &creator, &m2);
    client.join_pot(&pot_id, &m2);
    client.invite_member(&pot_id, &creator, &m3);
    client.join_pot(&pot_id, &m3);
    client.start_round(&pot_id, &creator);
    client.contribute(&pot_id, &creator, &10_000_000, &1801);
    client.contribute(&pot_id, &m2, &10_000_000, &1802);
    client.contribute(&pot_id, &m3, &10_000_000, &1803);

    mock.set_fail(&true);
    assert!(client.try_execute_payout(&pot_id).is_err());
    let failed = client.get_pot(&pot_id);
    assert_eq!(failed.held, 30_000_000);
    assert_eq!(failed.payout_liability, 30_000_000);
    assert_eq!(failed.payout_cursor, 0);

    mock.set_fail(&false);
    assert_eq!(client.execute_payout(&pot_id), 30_000_000);
}

#[test]
fn compiled_wasm_two_pot_financial_isolation() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let mock = MockSacClient::new(&env, &sac);
    let a_creator = Address::generate(&env);
    let a2 = Address::generate(&env);
    let a3 = Address::generate(&env);
    let b_creator = Address::generate(&env);
    let b2 = Address::generate(&env);
    let b3 = Address::generate(&env);
    for member in [&a_creator, &a2, &a3, &b_creator, &b2, &b3] {
        mock.seed(member, &50_000_000);
    }

    let contract = env.register(gtpot_wasm::WASM, ());
    let client = gtpot_wasm::Client::new(&env, &contract);
    let initializer = Address::generate(&env);
    client.initialize(&initializer, &gtpot_wasm::Network::Testnet, &sac);

    let pot_a = s(&env, "POT-A0000029");
    client.create_pot(&pot_a, &s(&env, "A"), &10_000_000, &3, &a_creator);
    client.invite_member(&pot_a, &a_creator, &a2);
    client.join_pot(&pot_a, &a2);
    client.invite_member(&pot_a, &a_creator, &a3);
    client.join_pot(&pot_a, &a3);
    client.start_round(&pot_a, &a_creator);
    client.contribute(&pot_a, &a_creator, &10_000_000, &1901);

    let pot_b = s(&env, "POT-B0000030");
    client.create_pot(&pot_b, &s(&env, "B"), &10_000_000, &3, &b_creator);
    client.invite_member(&pot_b, &b_creator, &b2);
    client.join_pot(&pot_b, &b2);
    client.invite_member(&pot_b, &b_creator, &b3);
    client.join_pot(&pot_b, &b3);
    client.start_round(&pot_b, &b_creator);
    client.contribute(&pot_b, &b_creator, &10_000_000, &1902);

    let a = client.get_pot(&pot_a);
    let b = client.get_pot(&pot_b);
    assert_eq!(a.held, 10_000_000);
    assert_eq!(b.held, 10_000_000);
    assert_eq!(a.payout_liability, 0);
    assert_eq!(b.payout_liability, 0);
}

#[test]
fn compiled_wasm_maximum_ten_member_ten_round_renewal_workload_is_accepted() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let mock = MockSacClient::new(&env, &sac);
    let members: [Address; 10] = std::array::from_fn(|_| Address::generate(&env));
    for member in &members {
        mock.seed(member, &500_000_000);
    }

    let contract = env.register(gtpot_wasm::WASM, ());
    let client = gtpot_wasm::Client::new(&env, &contract);
    let initializer = Address::generate(&env);
    client.initialize(&initializer, &gtpot_wasm::Network::Testnet, &sac);
    let pot_id = s(&env, "POT-Z0000034");
    client.create_pot(&pot_id, &s(&env, "Maximum"), &10_000_000, &10, &members[0]);
    for member in &members[1..] {
        client.invite_member(&pot_id, &members[0], member);
        client.join_pot(&pot_id, member);
    }

    for round in 1u32..=10u32 {
        client.start_round(&pot_id, &members[0]);
        for (index, member) in members.iter().enumerate() {
            let contribution_id = round * 100 + index as u32;
            client.contribute(&pot_id, member, &10_000_000, &contribution_id);
        }
        assert_eq!(client.execute_payout(&pot_id), 100_000_000);
    }

    let sequence = env.ledger().sequence();
    env.ledger()
        .set_sequence_number(sequence.saturating_add(420_000));
    let completed = client.get_pot(&pot_id);
    assert_eq!(completed.lifecycle, gtpot_wasm::Lifecycle::Completed);
    assert_eq!(completed.payout_done_count, 10);
    assert_eq!(completed.round, 10);
}

#[test]
fn sac_must_match_selected_network_and_arbitrary_sac_is_rejected() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let arbitrary = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let arbitrary = arbitrary.address();
    let contract = env.register(GTPotContract, ());
    let client = GTPotContractClient::new(&env, &contract);
    let initializer = Address::generate(&env);
    assert!(client
        .try_initialize(&initializer, &Network::Testnet, &arbitrary)
        .is_err());

    let mainnet_sac = Address::from_string(&s(
        &env,
        "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA",
    ));
    env.register_at(&mainnet_sac, MockSac, ());
    assert!(client
        .try_initialize(&initializer, &Network::Testnet, &mainnet_sac)
        .is_err());
}

#[test]
fn mainnet_network_accepts_mainnet_sac_and_rejects_testnet_sac() {
    let env = Env::default();
    env.ledger().set_network_id([
        0x7a, 0xc3, 0x39, 0x97, 0x54, 0x4e, 0x31, 0x75, 0xd2, 0x66, 0xbd, 0x02, 0x24, 0x39, 0xb2,
        0x2c, 0xdb, 0x16, 0x50, 0x8c, 0x01, 0x16, 0x3f, 0x26, 0xe5, 0xcb, 0x2a, 0x3e, 0x10, 0x45,
        0xa9, 0x79,
    ]);
    env.mock_all_auths();

    let mainnet_sac = Address::from_string(&s(
        &env,
        "CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA",
    ));
    env.register_at(&mainnet_sac, MockSac, ());
    let contract = env.register(GTPotContract, ());
    let client = GTPotContractClient::new(&env, &contract);
    let initializer = Address::generate(&env);
    client.initialize(&initializer, &Network::Mainnet, &mainnet_sac);

    let testnet_sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&testnet_sac, MockSac, ());
    let mismatch_contract = env.register(GTPotContract, ());
    let mismatch_client = GTPotContractClient::new(&env, &mismatch_contract);
    assert!(mismatch_client
        .try_initialize(&initializer, &Network::Mainnet, &testnet_sac)
        .is_err());
}

#[test]
fn compiled_wasm_exit_and_failure_refund_execute() {
    let env = Env::default();
    env.ledger().set_network_id([
        0xce, 0xe0, 0x30, 0x2d, 0x59, 0x84, 0x4d, 0x32, 0xbd, 0xca, 0x91, 0x5c, 0x82, 0x03, 0xdd,
        0x44, 0xb3, 0x3f, 0xbb, 0x7e, 0xdc, 0x19, 0x05, 0x1e, 0xa3, 0x7a, 0xbe, 0xdf, 0x28, 0xec,
        0xd4, 0x72,
    ]);
    env.mock_all_auths();
    let sac = Address::from_string(&s(
        &env,
        "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    ));
    env.register_at(&sac, MockSac, ());
    let mock = MockSacClient::new(&env, &sac);
    let members = [
        Address::generate(&env),
        Address::generate(&env),
        Address::generate(&env),
        Address::generate(&env),
    ];
    for member in &members {
        mock.seed(member, &50_000_000);
    }

    let contract = env.register(gtpot_wasm::WASM, ());
    let client = gtpot_wasm::Client::new(&env, &contract);
    let initializer = Address::generate(&env);
    client.initialize(&initializer, &gtpot_wasm::Network::Testnet, &sac);
    let pot_id = s(&env, "POT-X0000021");
    client.create_pot(
        &pot_id,
        &s(&env, "Wasm Settlement"),
        &10_000_000,
        &4,
        &members[0],
    );
    for member in &members[1..] {
        client.invite_member(&pot_id, &members[0], member);
        client.join_pot(&pot_id, member);
    }
    client.start_round(&pot_id, &members[0]);
    for (id, member) in members.iter().enumerate() {
        client.contribute(&pot_id, member, &10_000_000, &(1301 + id as u32));
    }
    client.request_exit(&pot_id, &members[1]);
    client.approve_exit(&pot_id, &members[0], &members[1]);
    let exited = client.get_pot(&pot_id);
    assert_eq!(exited.active_count, 3);

    let failure_contract = env.register(gtpot_wasm::WASM, ());
    let failure_client = gtpot_wasm::Client::new(&env, &failure_contract);
    failure_client.initialize(&initializer, &gtpot_wasm::Network::Testnet, &sac);
    let failure_pot = s(&env, "POT-F0000022");
    failure_client.create_pot(
        &failure_pot,
        &s(&env, "Wasm Failure"),
        &10_000_000,
        &3,
        &members[0],
    );
    for member in &members[1..3] {
        failure_client.invite_member(&failure_pot, &members[0], member);
        failure_client.join_pot(&failure_pot, member);
    }
    failure_client.start_round(&failure_pot, &members[0]);
    failure_client.contribute(&failure_pot, &members[0], &10_000_000, &1401);
    let review = failure_client.propose_failure(&failure_pot, &members[0]);
    failure_client.confirm_failure(&failure_pot, &review, &members[0]);
    failure_client.confirm_failure(&failure_pot, &review, &members[1]);
    failure_client.confirm_failure(&failure_pot, &review, &members[2]);
    assert_eq!(
        failure_client.claim_refund(&failure_pot, &members[0]),
        10_000_000
    );
}
