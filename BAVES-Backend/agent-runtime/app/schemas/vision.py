from typing import List, Optional
from pydantic import BaseModel, Field
from app.schemas.stakeholder import AiConnectionDto


class DiagramImageDto(BaseModel):
    imageId: str = "img-1"
    mimeType: str = "image/png"
    base64Data: str
    altText: Optional[str] = None


class DescribeDiagramsRequest(BaseModel):
    requestId: str = "diagram-desc-01"
    images: List[DiagramImageDto] = Field(default_factory=list)
    documentContext: Optional[str] = None
    language: str = "vi"
    aiConnection: AiConnectionDto = Field(default_factory=AiConnectionDto)


class DiagramCaptionDto(BaseModel):
    imageId: str
    caption: str
    usedAltText: bool = False


class DescribeDiagramsResponse(BaseModel):
    requestId: str
    captions: List[DiagramCaptionDto] = Field(default_factory=list)
    error: Optional[str] = None
