#![cfg(test)]

extern crate std;

use super::*;
use soroban_sdk::Env;

#[test]
fn ping_returns_default() {
    let env = Env::default();
    let contract_id = env.register(GTPotEnvironmentContract, ());
    let client = GTPotEnvironmentContractClient::new(&env, &contract_id);
    assert_eq!(client.ping(), 1);
}
