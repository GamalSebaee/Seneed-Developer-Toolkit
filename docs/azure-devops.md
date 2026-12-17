# Azure DevOps

Seneed only reads. It never comments on, votes for, completes or changes a pull request.

## Review a pull request on your computer

```
/seneed:review pr 242
```

A link to the pull request works too. Seneed sees from the address of `origin` that the project is on Azure DevOps.

| | Without the Azure CLI | With the Azure CLI |
|---|---|---|
| `review pr 242` | ✅ The exact commits of both sides. The target's name is the branch that points to the compared commit, or unknown | ✅ Also the title, branch names and link |
| `review pr 242` with merge conflicts | ❌ Name the branches: `review branch feature/login against develop` | ✅ |
| `review` finds your open pull request by itself | ❌ It compares your branch with the closest base branch | ✅ |

To add the [Azure CLI](https://aka.ms/azure-cli), install it and run these once:

```bash
az extension add --name azure-devops
az login
```

## Check every pull request in Azure Pipelines

The pipeline runs Seneed's fixed checks: no AI, no tokens, no secrets, and no project code. Nobody on the team needs Node.js
for it.

1. Copy [seneed-pr-review.yml](../integrations/azure-devops/seneed-pr-review.yml) into your repository, for example as
   `azure-pipelines/seneed-pr-review.yml`, and merge it.
2. **Pipelines › New pipeline › Azure Repos Git ›** your repository **› Existing Azure Pipelines YAML file**. Choose the file and
   save.
3. **Project settings › Repositories ›** your repository **› Policies ›** your target branch **› Build validation › +**. Choose the
   pipeline. Start with **Optional**. Change it to **Required** when the team agrees with the rules.

New problems appear in the run, with their file and line. The report is in the summary of the run, and as an artifact.

| Variable | Default | |
|---|---|---|
| `seneedFailOn` | `high` | The lowest severity that fails the run, or `none` |
| `seneedWorkingDirectory` | `.` | The folder of the app, when it is not the top of the repository |
| `seneedVersion` | `main` | A tag or commit of Seneed keeps every run the same |

**Rules come from the target branch.** Run `init`, approve the rules and merge the `.seneed` folder there first. Until then only the
general checks run, and the report names the others. Your own rules in `.seneed/context/review-rules.md` need AI, so the pipeline
lists them as not checked.

**Your agents cannot reach GitHub?** Copy the Seneed repository into your own project, and change the address in the step
*Get Seneed*.

> The commands of this pipeline are tested. The complete pipeline has not run in a live Azure DevOps project yet.
