"""One-time owner setup in Google Cloud Shell. No downloaded keys or GitHub secrets."""

import json
import subprocess
import sys
import time

PROJECT = "fretroom-b4428cdf"
NUMBER = "395715575773"
REPO = "wpulier/fretroom-sdk"
REPO_ID = "1503920097"
OWNER_ID = "37934059"
WORKFLOW = f"{REPO}/.github/workflows/fretroom.yml@refs/heads/main"
POOL = "fretroom-releases"
POOL_PATH = f"projects/{NUMBER}/locations/global/workloadIdentityPools/{POOL}"
PROVIDER = "github"
ISSUER = "https://token.actions.githubusercontent.com"
MAPPING = {"google.subject": "assertion.sub", "attribute.repository_id": "assertion.repository_id"}
CONDITION = (
    f"assertion.repository_id == '{REPO_ID}' && "
    f"assertion.repository_owner_id == '{OWNER_ID}' && "
    f"assertion.repository == '{REPO}' && "
    "assertion.ref == 'refs/heads/main' && "
    f"assertion.workflow_ref == '{WORKFLOW}' && "
    "(assertion.event_name == 'push' || assertion.event_name == 'workflow_dispatch')"
)
ACCOUNT = "fretroom-hosting"
EMAIL = f"{ACCOUNT}@{PROJECT}.iam.gserviceaccount.com"
DISPLAY = "Fretroom Hosting releases"
ROLE_ID = "fretroomHostingRelease"
ROLE = f"projects/{PROJECT}/roles/{ROLE_ID}"
MEMBER = f"principalSet://iam.googleapis.com/{POOL_PATH}/attribute.repository_id/{REPO_ID}"
TRUST = "roles/iam.workloadIdentityUser"
PERMISSIONS = sorted([
    "firebase.projects.get",
    "firebasehosting.sites.get",
    "firebasehosting.sites.list",
    "firebasehosting.sites.update",
    "resourcemanager.projects.get",
    "serviceusage.services.get",
    "serviceusage.services.use",
])


def cloud(*args):
    output = subprocess.check_output(
        ["gcloud", *args, f"--project={PROJECT}", "--format=json", "--quiet"], text=True
    )
    return json.loads(output) if output.strip() else {}


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def ensure_federation():
    pools = ("iam", "workload-identity-pools")
    location = "--location=global"
    entries = cloud(*pools, "list", location)
    pool = next((p for p in entries if p["name"] == POOL_PATH), None)
    if pool is None:
        cloud(*pools, "create", POOL, location, f"--display-name={DISPLAY}")
    else:
        require(pool.get("displayName") == DISPLAY and pool.get("state") == "ACTIVE"
                and not pool.get("disabled"), "Unexpected or disabled release pool. Check IAM.")
    args = [location, f"--workload-identity-pool={POOL}"]
    providers = cloud(*pools, "providers", "list", *args)
    if not providers:
        cloud(*pools, "providers", "create-oidc", PROVIDER, *args, f"--issuer-uri={ISSUER}",
              "--attribute-mapping=" + ",".join(f"{k}={v}" for k, v in MAPPING.items()),
              f"--attribute-condition={CONDITION}")
    else:
        p = providers[0]
        require(len(providers) == 1 and p["name"] == f"{POOL_PATH}/providers/{PROVIDER}"
                and p.get("state") == "ACTIVE" and not p.get("disabled")
                and p.get("oidc", {}).get("issuerUri") == ISSUER
                and not p["oidc"].get("allowedAudiences") and not p["oidc"].get("jwksJson")
                and p.get("attributeMapping") == MAPPING and p.get("attributeCondition") == CONDITION,
                "Unexpected identity provider. No existing trust settings were replaced.")


def ensure_account():
    accounts = cloud("iam", "service-accounts", "list")
    account = next((a for a in accounts if a["email"] == EMAIL), None)
    if account is None:
        cloud("iam", "service-accounts", "create", ACCOUNT, f"--display-name={DISPLAY}")
    else:
        require(account.get("displayName") == DISPLAY and not account.get("disabled"),
                "Unexpected or disabled Hosting service account. Check IAM.")
    # Wait for a newly-created account to propagate before granting any access.
    for delay in (0, 3, 8, 15, 30):
        time.sleep(delay)
        try:
            policy = cloud("iam", "service-accounts", "get-iam-policy", EMAIL)
            break
        except subprocess.CalledProcessError:
            if delay == 30:
                raise
    require(all(b["role"] == TRUST and b["members"] == [MEMBER] and "condition" not in b
                for b in policy.get("bindings", [])), "Unexpected bindings on release account.")
    require(not cloud("iam", "service-accounts", "keys", "list",
                      f"--iam-account={EMAIL}", "--managed-by=user"),
            "The release account has user-managed keys. Resolve this in IAM before continuing.")
    bindings = cloud("projects", "get-iam-policy", PROJECT).get("bindings", [])
    member = f"serviceAccount:{EMAIL}"
    require(all(b["role"] == ROLE and "condition" not in b for b in bindings if member in b["members"]),
            "The release account already has other project roles. Check IAM.")
    roles = cloud("iam", "roles", "list")
    role = next((r for r in roles if r["name"] == ROLE), None)
    if role is None:
        cloud("iam", "roles", "create", ROLE_ID, f"--title={DISPLAY}", "--stage=GA",
              "--permissions=" + ",".join(PERMISSIONS))
    else:
        role = cloud("iam", "roles", "describe", ROLE_ID)
        require(sorted(role["includedPermissions"]) == PERMISSIONS and role["stage"] == "GA",
                "Unexpected release role. No existing permissions were replaced.")
    if not any(b["role"] == ROLE and member in b["members"] for b in bindings):
        cloud("projects", "add-iam-policy-binding", PROJECT, f"--member={member}",
              f"--role={ROLE}", "--condition=None")
    if not policy.get("bindings"):
        cloud("iam", "service-accounts", "add-iam-policy-binding", EMAIL,
              f"--member={MEMBER}", f"--role={TRUST}", "--condition=None")


def main():
    require(len(sys.argv) == 1, "Run python3 google/enable-releases.py with no arguments.")
    project = cloud("projects", "describe", PROJECT)
    require(str(project["projectNumber"]) == NUMBER and project["lifecycleState"] == "ACTIVE",
            "Unexpected project. Stopping before making any changes.")
    print(f"Enabling keyless Hosting releases from {REPO} on {PROJECT}.")
    cloud("services", "enable", "iam.googleapis.com", "iamcredentials.googleapis.com",
          "sts.googleapis.com")
    ensure_federation()
    ensure_account()
    print("Hosting access configured. Allow a few minutes for Google to apply the permissions.")
    print(f"Run the Fretroom workflow on main at https://github.com/{REPO}/actions/workflows/fretroom.yml")


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError:
        sys.exit("Google setup stopped. Resolve the error above and run this same command again.")
