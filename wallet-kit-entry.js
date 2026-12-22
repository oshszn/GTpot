import { StellarWalletsKit } from "@creit.tech/stellar-wallets-kit";
import { defaultModules } from "@creit.tech/stellar-wallets-kit/modules/utils";

window.GTPotWalletKit = {
  init() {
    const modules = defaultModules();
    StellarWalletsKit.init({
      modules,
      network: "Test SDF Network ; September 2015"
    });
    return { StellarWalletsKit, modules };
  }
};
