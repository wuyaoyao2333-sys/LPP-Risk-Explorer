# Deploy on Render

## Recommended: Blueprint deployment

1. Extract the deployment ZIP.
2. Upload every extracted file to the root of a GitHub repository.
3. In Render, select **New > Blueprint**.
4. Connect the GitHub repository and keep the Blueprint path as `render.yaml`.
5. Review the free Web Service and select **Apply**.

Render builds the Docker image and starts the Flask application on the port supplied through `PORT`. The health check endpoint is `/health`.

## Manual Web Service deployment

If Blueprint deployment is unavailable, select **New > Web Service**, connect the repository, and use these settings:

- Language: `Docker`
- Branch: `main`
- Dockerfile path: `./Dockerfile`
- Health check path: `/health`
- Environment variable: `PORT=10000`
- Environment variable: `LPP_OUTPUT_DIR=/tmp/lpp-risk-explorer`

The generated batch and report files use temporary storage and can be removed whenever Render restarts the service. Model, configuration, reference data, and website assets are included in the repository and are unaffected.
