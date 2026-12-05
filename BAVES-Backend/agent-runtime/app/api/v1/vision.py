from fastapi import APIRouter
from app.schemas.vision import DescribeDiagramsRequest, DescribeDiagramsResponse
from app.services.vision_service import VisionService

router = APIRouter(prefix="/v1/vision", tags=["Vision"])
_service = VisionService()


@router.post("/describe-diagrams", response_model=DescribeDiagramsResponse)
def describe_diagrams(req: DescribeDiagramsRequest) -> DescribeDiagramsResponse:
    return _service.describe_diagrams(req)
