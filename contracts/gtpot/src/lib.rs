#![no_std]

use soroban_sdk::{contract, contractimpl, symbol_short, Env};

#[contract]
pub struct GTPotEnvironmentContract;

#[contractimpl]
impl GTPotEnvironmentContract {
    pub fn ping(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&symbol_short!("PING"))
            .unwrap_or(1)
    }
}

#[cfg(test)]
mod test;
