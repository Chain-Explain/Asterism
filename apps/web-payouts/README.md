# web-payouts

Web app for the [`payouts` contract](../../contracts/payouts/README.md), on Stellar testnet. An organiser certifies a class in one transaction and each student claims their own stipend.

> **Unaudited. Testnet only.** Never use it with real money.

## Run

Needs Node 22 and pnpm. There is no server, database or configuration: the page talks directly to Stellar testnet, using the contracts in [`deployments/testnet.json`](../../deployments/testnet.json).

```bash
pnpm install
pnpm --filter @asterism/web-payouts dev
```

Open <http://localhost:3000>.

## Try it without a wallet

1. Go to **Pay a class** and choose **Use a test account**, then **Get 50 test USDC**.
2. **Open a programme** and **Add funds**.
3. Click **Add a test student** a few times, enter a course name, and **Certify class**.
4. **Revoke** one student, then **Open** another student's certificate.
5. Choose **Continue as this test student** and **Claim stipend**. Then **Try to claim again**: the contract refuses.

To use your own account, install [Freighter](https://www.freighter.app), switch it to Test Net and choose **Connect Freighter**.

## How it works

- **Certificates travel in the link.** The holder's name, course and proof are in the URL fragment, which browsers do not send to servers. Only a salted hash goes on chain. Anyone with the link can read the name, but only the named account can claim.
- **The organiser keeps the certificates.** The chain stores one Merkle root per class, so the page saves certificates in the browser and offers a download. They cannot be recovered from the chain.
- **The contract decides.** The page shows a certificate's state, but every rule (one payment, right person, not revoked, before the deadline) is enforced by the contract.
- **Test accounts** are throwaway testnet keys kept in this browser's local storage. Never send them anything of value.

## Configure (optional)

| Variable                           | Default                                  |
| ---------------------------------- | ---------------------------------------- |
| `NEXT_PUBLIC_REGISTRY_CONTRACT_ID` | `registry` in `deployments/testnet.json` |
| `NEXT_PUBLIC_PAYOUTS_CONTRACT_ID`  | `payouts` in `deployments/testnet.json`  |
| `NEXT_PUBLIC_STELLAR_RPC_URL`      | `https://soroban-testnet.stellar.org`    |
